/**
 * Reading a photographed page (canvas page 30): the words come in on the page itself, with the photo
 * kept in its corner. When it can't be read, the photo can still be the page.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { getEffectiveDefaultTranslation } from '@/utils/profile-cache';
import { findScriptureInOcrText } from '@/utils/ocr/ocr-scripture';
import type { PrototypeComposeSeed } from '../../layouts/proto-shell-context';
import { buildScannedPassageNoteHtml, buildScannedTextNoteHtml } from '../../lib/scan-note-html';
import { identifyPassage } from '../prototype/scan/useScanText';
import { SCAN_TEXT_ACCEPT } from '../prototype/scan/scan-text-events';
import Layer from './Layer';
import { CORNER, isHardToRead, keepPhoto, splitTitle, WHOLE } from './scan-photo';

/** As in the scan sheet: a page this much made of one passage is that passage. */
const PASSAGE_PAGE = 0.5;

type Props = {
  open: boolean;
  file: File | null;
  onRetake: (file: File) => void;
  onClose: () => void;
  onCreate: (seed: PrototypeComposeSeed) => void;
};

export default function ScanPage({ open, file, onRetake, onClose, onCreate }: Props) {
  const [hard, setHard] = useState(false);
  const again = useRef<HTMLInputElement>(null);
  const done = useRef(onCreate);
  done.current = onCreate;
  /* The blank page it was started from, when there is one. */
  const [paper] = useState(() => document.querySelector('.proto-blank-note-scan')?.closest<HTMLElement>('.proto-editor-paper') ?? null);
  const [photo, setPhoto] = useState<string | null>(null);

  useEffect(() => {
    if (!file) return undefined;
    const url = URL.createObjectURL(file);
    setPhoto(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!file || !open) return undefined;
    let live = true;
    let reading = true;
    setHard(false);
    void (async () => {
      try {
        const ocr = await import('@/utils/ocr/recognize-image-text');
        const { text, confidence } = await ocr.recognizeImageText(file);
        reading = false;
        if (!live) return;
        const scan = findScriptureInOcrText(text);
        if (isHardToRead(scan.text.split(/\s+/).filter(Boolean).length, confidence)) return setHard(true);
        const defaultTranslation = getEffectiveDefaultTranslation();
        const { match } = await identifyPassage(scan.text, defaultTranslation);
        if (!live) return;
        keepPhoto(file, CORNER);
        if (match && match.precision >= PASSAGE_PAGE) return done.current({ contentHtml: buildScannedPassageNoteHtml(match) });
        const { title, rest } = splitTitle(scan.paragraphs);
        done.current({ title, contentHtml: buildScannedTextNoteHtml(rest, { defaultTranslation }) });
      } catch {
        reading = false;
        if (live) setHard(true);
      }
    })();
    return () => {
      live = false;
      if (reading) void import('@/utils/ocr/recognize-image-text').then((ocr) => ocr.terminateOcr()).catch(() => {});
    };
  }, [file, open]);

  if (!open) return null;
  const keep = () => {
    if (!file) return;
    keepPhoto(file, WHOLE);
    /* A page with nothing in it is never saved, so it starts with a name to change. */
    onCreate({ title: 'A photographed page', contentHtml: '<p></p>' });
  };
  const body: ReactNode = hard ? (
    <div className="h4-scan">
      <h2>That one was hard to read.</h2>
      <p>More light or a flatter page often helps. You can also keep the photo as it is.</p>
      {photo ? <img className="h4-scan__photo" src={photo} alt="The page you photographed" /> : null}
      <div className="h4-scan__do">
        <button type="button" className="h4-go" onClick={() => again.current?.click()}>Take again</button>
        <button type="button" className="h4-pill" onClick={keep}>Keep photo</button>
      </div>
      <input
        ref={again} type="file" accept={SCAN_TEXT_ACCEPT} hidden tabIndex={-1} aria-hidden
        onChange={(event) => {
          const next = event.target.files?.[0];
          event.target.value = '';
          if (next) onRetake(next);
        }}
      />
    </div>
  ) : (
    <div className="h4-scan h4-scan--reading" role="status">
      {photo ? <img className="h4-corner" src={photo} alt="" /> : null}
      <span className="h4-scan__bones" aria-hidden><i /><i /><i /><i /><i /></span>
      <p>Reading your page</p>
      <button type="button" className="h4-pill" onClick={onClose}>Cancel</button>
    </div>
  );
  return paper?.isConnected ? createPortal(<div className="h4 h4-scan-on">{body}</div>, paper) : <Layer label="Scan a page" onClose={onClose}>{body}</Layer>;
}
