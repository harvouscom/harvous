/**
 * Writing an email in the email itself (Derek, 2027-01-01, canvas page "The builder": A). The sheet
 * looks like what arrives, and + or / adds a block. Review shows the real HTML, and who gets it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { NodeSelection, Selection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import Placeholder from '@tiptap/extension-placeholder';
import Icon, { type IconName } from '@/components/react/Icon';
import { saveEmail, useEmailAudience, useTestEmail, type AdminEmail } from '@/hooks/queries/useAdminEmails';
import { emailLink, emailProblems, renderEmail, type EmailDraft, type EmailNode } from '@/utils/email-blocks';
import { toast } from '@/utils/toast';
import { APIError } from '../../../../spa/src/lib/api';
import { EmailButton, EmailDiscover } from './email-nodes';
import { DiscoverPanel, PassagePanel, PicturePanel } from './EmailPanels';

const SECONDARY = 'proto-settings-btn proto-settings-btn--secondary';
const PRIMARY = 'proto-settings-btn proto-ink-on-accent';
const say = (error: unknown) => toast.error(error instanceof Error ? error.message : 'That didn’t work');

type PanelName = 'picture' | 'discover' | 'passage' | null;
type Block = { name: string; icon: IconName; add: (editor: Editor, open: (panel: PanelName) => void) => void };

/** Puts a block where the cursor is: in place of an empty line, or after the block being written. */
function insertBlock(editor: Editor, content: EmailNode | EmailNode[], focus = true) {
  const { $from, to } = editor.state.selection;
  const top = $from.depth ? $from.node(1) : null;
  const empty = top?.type.name === 'paragraph' && !top.content.size;
  const at = empty ? { from: $from.before(1), to: $from.after(1) } : $from.depth ? $from.after(1) : to;
  editor
    .chain()
    .insertContentAt(at, content)
    .command(({ tr }) => {
      // A button or Discover block lands selected, and the next key typed would replace it.
      const next = tr.selection instanceof NodeSelection ? Selection.findFrom(tr.doc.resolve(tr.selection.to), 1, true) : null;
      if (next) tr.setSelection(next);
      return true;
    })
    .run();
  if (focus) editor.commands.focus();
}

const LINE: EmailNode = { type: 'paragraph' };
const BLOCKS: Block[] = [
  { name: 'Text', icon: 'pen', add: (e) => insertBlock(e, LINE) },
  { name: 'Quote', icon: 'quote-left', add: (e) => insertBlock(e, { type: 'blockquote', content: [LINE] }) },
  { name: 'Passage', icon: 'scroll', add: (_, open) => open('passage') },
  { name: 'Button', icon: 'link', add: (e) => insertBlock(e, { type: 'emailButton', attrs: { label: '', href: '' } }, false) },
  { name: 'Discover', icon: 'compass', add: (_, open) => open('discover') },
  { name: 'List', icon: 'list', add: (e) => insertBlock(e, { type: 'bulletList', content: [{ type: 'listItem', content: [LINE] }] }) },
  { name: 'Divider', icon: 'horizontal-rule', add: (e) => insertBlock(e, [{ type: 'horizontalRule' }, LINE]) },
];

/** One save at a time, each carrying the version before it. A refused one stops saving for good. */
function useAutosave(email: AdminEmail) {
  const [state, setState] = useState<'saved' | 'saving' | 'unsaved' | 'changed'>('saved');
  const version = useRef(email.version);
  const waiting = useRef<EmailDraft | null>(null);
  const running = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stopped = useRef(false);

  /** True once everything written so far is stored. */
  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    if (running.current) return running.current.then(() => (waiting.current ? flush() : !stopped.current));
    const draft = waiting.current;
    if (stopped.current) return Promise.resolve(false);
    if (!draft) return Promise.resolve(true);
    waiting.current = null;
    setState('saving');
    running.current = saveEmail(email.id, { ...draft, version: version.current })
      .then((saved) => {
        version.current = saved.version;
        setState(waiting.current ? 'unsaved' : 'saved');
        return true;
      })
      .catch((error: unknown) => {
        if (error instanceof APIError && error.code === 'CHANGED') {
          stopped.current = true;
          setState('changed');
        } else {
          waiting.current ??= draft;
          setState('unsaved');
          timer.current = setTimeout(() => void flush(), 5000);
        }
        return false;
      })
      .finally(() => {
        running.current = null;
      });
    return running.current;
  }, [email.id]);

  const change = useCallback(
    (draft: EmailDraft) => {
      if (stopped.current) return;
      waiting.current = draft;
      setState('unsaved');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 800);
    },
    [flush],
  );

  useEffect(() => {
    const leaving = (event: BeforeUnloadEvent) => {
      if (waiting.current || running.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', leaving);
    return () => {
      window.removeEventListener('beforeunload', leaving);
      void flush();
    };
  }, [flush]);

  return { state, change, flush };
}

function AddBlock({ editor, menu, setMenu, open }: { editor: Editor; menu: boolean; setMenu: (on: boolean) => void; open: (panel: PanelName) => void }) {
  const list = useRef<HTMLDivElement>(null);
  /** Where the block being written starts, so the + sits beside it. */
  const top = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const { $from, from } = e.state.selection;
      const el = e.view.dom.isConnected ? e.view.nodeDOM($from.depth ? $from.before(1) : from) : null;
      return el instanceof HTMLElement ? el.offsetTop : 0;
    },
  });

  useEffect(() => {
    if (!menu) return;
    list.current?.scrollIntoView({ block: 'nearest' });
    list.current?.querySelector('button')?.focus({ preventScroll: true });
    const away = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest('.admin-emails__add'))) setMenu(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [menu, setMenu]);

  function move(event: React.KeyboardEvent) {
    const items = [...(list.current?.querySelectorAll('button') ?? [])];
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.key === 'Escape') {
      setMenu(false);
      editor.commands.focus();
    } else if (step) {
      event.preventDefault();
      items[(items.indexOf(document.activeElement as HTMLButtonElement) + step + items.length) % items.length]?.focus();
    }
  }

  return (
    <div className="admin-emails__add" style={{ top }}>
      <button type="button" className="admin-emails__plus proto-ink-on-accent" aria-label="Add a block" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
        <Icon name="plus" size={12} />
      </button>
      {menu ? (
        <div ref={list} className="admin-emails__menu" role="menu" aria-label="Add a block" onKeyDown={move}>
          {BLOCKS.map((block) => (
            <button
              key={block.name}
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(false);
                block.add(editor, open);
              }}
            >
              <Icon name={block.icon} size={15} />
              {block.name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Marks({ editor }: { editor: Editor }) {
  const [link, setLink] = useState<string | null>(null);
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ bold: e.isActive('bold'), italic: e.isActive('italic'), link: e.isActive('link'), href: String(e.getAttributes('link').href ?? ''), none: e.state.selection.empty && !e.isActive('link') }),
  });
  if (link !== null) {
    return (
      <form
        className="admin-emails__row"
        onSubmit={(event) => {
          event.preventDefault();
          const href = emailLink(link);
          if (link.trim() && !href) return void toast.error('That doesn’t look like a link.');
          const chain = editor.chain().focus().extendMarkRange('link');
          (href ? chain.setLink({ href }) : chain.unsetLink()).run();
          setLink(null);
        }}
      >
        <input className="proto-settings-field__input" aria-label="Link" placeholder="harvous.com" autoFocus value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setLink(null)} />
        <button type="submit" className={SECONDARY}>Set link</button>
      </form>
    );
  }
  return (
    <div className="admin-emails__marks" role="group" aria-label="Text">
      <button type="button" aria-label="Bold" aria-pressed={on.bold} onClick={() => editor.chain().focus().toggleBold().run()}><Icon name="bold" size={14} /></button>
      <button type="button" aria-label="Italic" aria-pressed={on.italic} onClick={() => editor.chain().focus().toggleItalic().run()}><Icon name="italic" size={14} /></button>
      <button type="button" aria-label="Link" aria-pressed={on.link} disabled={on.none} onClick={() => setLink(on.href)}><Icon name="link" size={14} /></button>
    </div>
  );
}

function Review({ draft, phone, sent }: { draft: EmailDraft; phone: boolean; sent: AdminEmail | null }) {
  const audience = useEmailAudience(!sent);
  const [height, setHeight] = useState(900);
  const who = audience.data;
  const problems = emailProblems(draft);
  const out = renderEmail(draft, { unsubscribeUrl: 'https://harvous.com/newsletter/', address: who?.address ?? '' });
  const n = (value: number) => value.toLocaleString();
  return (
    <div className="admin-emails__desk">
      <iframe
        key={String(phone)}
        className="admin-emails__frame"
        title="The email as it will arrive"
        style={{ width: phone ? 390 : 664, height }}
        // No scripts. Same origin only so its height can be read.
        sandbox="allow-same-origin"
        srcDoc={out.html.replaceAll('https://app.harvous.com/images/', `${window.location.origin}/images/`)}
        onLoad={(e) => setHeight(e.currentTarget.contentDocument?.documentElement.scrollHeight ?? 900)}
      />
      <aside className="admin-emails__panel">
        {sent ? (
          <>
            <h2 className="pds-title">Sent</h2>
            <p>
              {sent.sentAt ? `${new Date(sent.sentAt).toLocaleDateString(undefined, { dateStyle: 'long' })}, to ` : 'To '}
              {n(sent.sentTo ?? 0)} people.
            </p>
          </>
        ) : (
          <>
            <h2 className="pds-title">Who can get it</h2>
            {audience.isError ? <p className="admin-emails__quiet" role="alert">{audience.error.message}</p> : null}
            {who ? (
              <dl>
                <dt>Everyone who gets emails</dt><dd>{n(who.everyone)}</dd>
                <dt>Members</dt><dd>{n(who.members)}</dd>
                <dt>Email only</dt><dd>{n(who.emailOnly)}</dd>
                <dt>Left out: unsubscribed</dt><dd>{n(who.unsubscribed)}</dd>
                <dt>Left out: bounced</dt><dd>{n(who.bounced)}</dd>
                <dt>Left out: children</dt><dd>{n(who.children)}</dd>
              </dl>
            ) : null}
            {problems.length ? (
              <ul className="admin-emails__problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
            ) : null}
            <p className="admin-emails__quiet">Sending to the list isn’t on yet. Send test emails only you.</p>
          </>
        )}
      </aside>
    </div>
  );
}

const SAVED = { saved: 'Saved', saving: 'Saving…', unsaved: 'Not saved yet', changed: 'Changed in another tab' };

export default function EmailBuilder({ email, onClose, onDuplicate }: { email: AdminEmail; onClose: () => void; onDuplicate: () => void }) {
  const sent = email.status === 'sent';
  const [draft, setDraft] = useState<EmailDraft>({ subject: email.subject, preview: email.preview, picture: email.picture, body: email.body });
  const [panel, setPanel] = useState<PanelName>(null);
  const [menu, setMenu] = useState(false);
  const [review, setReview] = useState(sent);
  const [phone, setPhone] = useState(false);
  const save = useAutosave(email);
  const test = useTestEmail(email.id);
  const latest = useRef(draft);
  /** TipTap has no page to measure until it has drawn itself once. */
  const [drawn, setDrawn] = useState(false);

  const edit = useCallback(
    (part: Partial<EmailDraft>) => {
      latest.current = { ...latest.current, ...part };
      setDraft(latest.current);
      save.change(latest.current);
    },
    [save.change],
  );

  // Kept the same object for good: new options on a render make TipTap redraw, and the cursor jumps back.
  const [options] = useState(() => ({
    extensions: [
      StarterKit.configure({ heading: false, code: false, codeBlock: false, strike: false, underline: false, link: { openOnClick: false, defaultProtocol: 'https' } }),
      Placeholder.configure({ placeholder: 'Write, or press / to add a block', showOnlyCurrent: true, includeChildren: true }),
      EmailButton,
      EmailDiscover,
    ],
    content: email.body,
    editorProps: {
      attributes: { 'aria-label': 'Email', role: 'textbox', 'aria-multiline': 'true' },
      handleKeyDown: (view: EditorView, event: KeyboardEvent) => {
        const { $from, empty } = view.state.selection;
        if (event.key !== '/' || !empty || $from.depth !== 1 || $from.parent.content.size) return false;
        event.preventDefault();
        setMenu(true);
        return true;
      },
    },
  }));
  const editor = useEditor({ ...options, onUpdate: ({ editor: e }) => edit({ body: e.getJSON() as EmailNode }) });

  useEffect(() => {
    if (!editor) return;
    const on = () => setDrawn(true);
    if (editor.isInitialized) on();
    editor.on('create', on);
    return () => void editor.off('create', on);
  }, [editor]);

  async function sendTest() {
    if (!sent && !(await save.flush())) return void toast.error('It has to be saved first.');
    test.mutate(undefined, { onSuccess: ({ to }) => toast.success(`Test sent to ${to}`), onError: say });
  }

  if (!editor) return null;
  const width = (on: boolean, name: string) => (
    <button type="button" aria-pressed={phone === on} className={`proto-chip${phone === on ? ' proto-chip--selected' : ''}`} onClick={() => setPhone(on)}>{name}</button>
  );

  return (
    <div className="admin-emails admin-emails--builder">
      <div className="admin-emails__bar">
        <button type="button" className={SECONDARY} onClick={onClose}>Emails</button>
        <span className="admin-emails__quiet" role="status">{sent ? 'Sent' : SAVED[save.state]}</span>
        {review ? null : <Marks editor={editor} />}
        <span className="admin-emails__space" />
        <div className="proto-chip-bar admin-emails__width" role="group" aria-label="Width">{width(false, 'Computer')}{width(true, 'Phone')}</div>
        <button type="button" className={SECONDARY} disabled={test.isPending} onClick={() => void sendTest()}>{test.isPending ? 'Sending…' : 'Send test'}</button>
        {sent ? (
          <button type="button" className={PRIMARY} onClick={onDuplicate}>Duplicate</button>
        ) : (
          <button type="button" className={PRIMARY} onClick={() => (setReview(!review), setPanel(null))}>{review ? 'Keep writing' : 'Review'}</button>
        )}
      </div>
      {save.state === 'changed' ? (
        <div className="admin-emails__changed" role="alert">
          <p>This email was changed in another tab, so nothing more is saved from here.</p>
          <button type="button" className={SECONDARY} onClick={() => window.location.reload()}>Load newest</button>
        </div>
      ) : null}
      {review ? <Review draft={draft} phone={phone} sent={sent ? email : null} /> : null}
      {/* Hidden, not gone, so coming back finds the cursor and undo where they were. */}
      {sent ? null : (
        <div className="admin-emails__desk" hidden={review}>
          <div className="admin-emails__letter" data-phone={phone ? 'true' : undefined}>
            <input className="admin-emails__subject" aria-label="Subject" placeholder="Subject" value={draft.subject} maxLength={250} onChange={(e) => edit({ subject: e.target.value })} />
            <input className="admin-emails__preview" aria-label="Preview line" placeholder="The line an inbox shows after the subject" value={draft.preview} maxLength={250} onChange={(e) => edit({ preview: e.target.value })} />
            <div className="email-sheet">
              <div className="email-sheet__picture">
                <img src={`/images/email/${draft.picture}.jpg`} alt="Header with the Harvous icon" width={1200} height={520} />
                <button type="button" className={SECONDARY} onClick={() => setPanel(panel === 'picture' ? null : 'picture')}>Change picture</button>
              </div>
              <div className="email-sheet__body">
                {drawn ? <AddBlock editor={editor} menu={menu} setMenu={setMenu} open={setPanel} /> : null}
                <EditorContent editor={editor} />
              </div>
              <p className="email-sheet__footer">Unsubscribe and your mailing address are added to every email.</p>
            </div>
          </div>
          {panel === 'picture' ? <PicturePanel picture={draft.picture} onPick={(picture) => edit({ picture })} onClose={() => setPanel(null)} /> : null}
          {panel === 'discover' ? (
            <DiscoverPanel
              onClose={() => setPanel(null)}
              onPick={(l) => insertBlock(editor, { type: 'emailDiscover', attrs: { slug: l.slug, title: l.title, line: l.description ?? '' } })}
            />
          ) : null}
          {panel === 'passage' ? (
            <PassagePanel
              onClose={() => setPanel(null)}
              onPick={(words, reference) => {
                const line = (text: string): EmailNode => ({ type: 'paragraph', content: [{ type: 'text', text }] });
                insertBlock(editor, { type: 'blockquote', content: [line(words), line(reference)] });
                setPanel(null);
              }}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
