/**
 * Writing an email in the email itself (Derek, 2027-01-01, canvas page "The builder": A). The sheet
 * looks like what arrives; + or / adds a block, and { a merge tag. Review shows the real HTML, and who gets it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { NodeSelection, Selection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import Placeholder from '@tiptap/extension-placeholder';
import Icon, { type IconName } from '@/components/react/Icon';
import { EMAIL_STATE, saveEmail, useTestEmail, type AdminEmail } from '@/hooks/queries/useAdminEmails';
import { emailLink, type EmailDraft, type EmailNode } from '@/utils/email-blocks';
import { cleanDelivery } from '@/utils/email-delivery';
import { toast } from '@/utils/toast';
import { APIError } from '../../../../spa/src/lib/api';
import { EMAIL_TAGS } from '@/data/email-tags';
import { EmailButton, EmailDiscover, EmailTag } from './email-nodes';
import { DiscoverPanel, PassagePanel, PicturePanel } from './EmailPanels';
import EmailReview from './EmailReview';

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

  return { state, change, flush, version: () => version.current };
}

type MenuItem = { name: string; icon?: IconName; note?: string; pick: () => void };

/** A short list that opens under its button: arrows move, Escape and a click elsewhere close it. */
function Menu({ label, items, onClose }: { label: string; items: MenuItem[]; onClose: (back: boolean) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const el = list.current;
    el?.scrollIntoView({ block: 'nearest' });
    el?.querySelector('button')?.focus({ preventScroll: true });
    const away = (event: PointerEvent) => {
      if (!(event.target instanceof Node && el?.parentElement?.contains(event.target))) close.current(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, []);

  function move(event: React.KeyboardEvent) {
    const buttons = [...(list.current?.querySelectorAll('button') ?? [])];
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.key === 'Escape') close.current(true);
    else if (step) {
      event.preventDefault();
      buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + step + buttons.length) % buttons.length]?.focus();
    }
  }

  return (
    <div ref={list} className="admin-emails__menu" role="menu" aria-label={label} onKeyDown={move}>
      {items.map((item) => (
        <button key={item.name} type="button" role="menuitem" onClick={() => (onClose(false), item.pick())}>
          {item.icon ? <Icon name={item.icon} size={15} /> : null}
          <span>{item.name}</span>
          {item.note ? <span className="admin-emails__quiet">{item.note}</span> : null}
        </button>
      ))}
    </div>
  );
}

type MenuName = 'block' | 'tag' | null;
type MenuProps = { editor: Editor; menu: MenuName; setMenu: (menu: MenuName) => void };

function AddBlock({ editor, menu, setMenu, open }: MenuProps & { open: (panel: PanelName) => void }) {
  /** Where the block being written starts, so the + sits beside it. */
  const top = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const { $from, from } = e.state.selection;
      const el = e.view.dom.isConnected ? e.view.nodeDOM($from.depth ? $from.before(1) : from) : null;
      return el instanceof HTMLElement ? el.offsetTop : 0;
    },
  });
  const close = (back: boolean) => (setMenu(null), back && editor.commands.focus());
  return (
    <div className="admin-emails__add" style={{ top }}>
      <button type="button" className="admin-emails__plus proto-ink-on-accent" aria-label="Add a block" aria-haspopup="menu" aria-expanded={menu === 'block'} onClick={() => setMenu(menu === 'block' ? null : 'block')}>
        <Icon name="plus" size={12} />
      </button>
      {menu === 'block' ? (
        <Menu label="Add a block" onClose={close} items={BLOCKS.map((block) => ({ name: block.name, icon: block.icon, pick: () => block.add(editor, open) }))} />
      ) : null}
    </div>
  );
}

function Marks({ editor, menu, setMenu }: MenuProps) {
  const [link, setLink] = useState<string | null>(null);
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ bold: e.isActive('bold'), italic: e.isActive('italic'), link: e.isActive('link'), href: String(e.getAttributes('link').href ?? ''), none: e.state.selection.empty && !e.isActive('link'), block: e.state.selection instanceof NodeSelection && e.state.selection.node.isBlock }),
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
      <div className="admin-emails__tags">
        <button type="button" aria-haspopup="menu" aria-expanded={menu === 'tag'} disabled={on.block} onClick={() => setMenu(menu === 'tag' ? null : 'tag')}>Merge tag</button>
        {menu === 'tag' ? (
          <Menu
            label="Merge tag"
            onClose={(back) => (setMenu(null), back && editor.commands.focus())}
            items={EMAIL_TAGS.map((tag) => ({
              name: tag.name,
              note: tag.example,
              pick: () => void editor.chain().focus().insertContentAt(editor.state.selection.to, { type: 'emailTag', attrs: { tag: tag.id, fallback: tag.fallback } }).run(),
            }))}
          />
        ) : null}
      </div>
    </div>
  );
}

const SAVED = { saved: 'Saved', saving: 'Saving…', unsaved: 'Not saved yet', changed: 'Changed in another tab' };

export default function EmailBuilder({ email, onClose, onDuplicate }: { email: AdminEmail; onClose: () => void; onDuplicate: () => void }) {
  /** Approved, so its words are settled: getting ready, waiting for its time, or gone. */
  const sent = email.status !== 'draft';
  const [draft, setDraft] = useState<EmailDraft>({ subject: email.subject, preview: email.preview, picture: email.picture, body: email.body, delivery: cleanDelivery(email.delivery) });
  const [panel, setPanel] = useState<PanelName>(null);
  const [menu, setMenu] = useState<MenuName>(null);
  const [review, setReview] = useState(sent || Boolean(email.problem));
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
      Placeholder.configure({ placeholder: 'Write, or press / for a block', showOnlyCurrent: true, includeChildren: true }),
      EmailButton,
      EmailDiscover,
      EmailTag,
    ],
    content: email.body,
    editorProps: {
      attributes: { 'aria-label': 'Email', role: 'textbox', 'aria-multiline': 'true' },
      handleKeyDown: (view: EditorView, event: KeyboardEvent) => {
        const { $from, empty } = view.state.selection;
        if (event.key === '{' && $from.parent.isTextblock) {
          event.preventDefault();
          setMenu('tag');
          return true;
        }
        if (event.key !== '/' || !empty || $from.depth !== 1 || $from.parent.content.size) return false;
        event.preventDefault();
        setMenu('block');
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
        <span className="admin-emails__quiet" role="status">{sent ? EMAIL_STATE[email.status] : SAVED[save.state]}</span>
        {review ? null : <Marks editor={editor} menu={menu} setMenu={setMenu} />}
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
      {review ? <EmailReview draft={draft} phone={phone} email={email} save={async () => ((await save.flush()) ? save.version() : null)} onDelivery={(part) => edit({ delivery: cleanDelivery({ ...latest.current.delivery, ...part }) })} /> : null}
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
