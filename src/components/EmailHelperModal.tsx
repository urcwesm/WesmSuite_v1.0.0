import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Mail,
  Package,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import { GeneratedFilePayload, bundleFilesAsZip, triggerBlobDownload } from '../utils/wesmGenerators';

/**
 * Extracts clean plain email addresses from semicolon/comma-separated lists
 * including formatted entries like `"Name" <user@domain.com>`.
 */
function extractPlainEmails(raw: string): string[] {
  const matches = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi);
  if (matches && matches.length > 0) {
    return Array.from(new Set(matches.map((e) => e.trim())));
  }
  return raw
    .split(/[;,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

interface EmailHelperModalProps {
  isOpen: boolean;
  mode: 'ser' | 'wer';
  toValue: string;
  ccValue: string;
  defaultTo: string;
  defaultCc: string;
  subject: string;
  body: string;
  files: GeneratedFilePayload[];
  savedToFolder?: boolean;
  savedFolderPath?: string;
  onSaveRecipients: (to: string, cc: string) => void;
  onLog: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
  onClose: () => void;
}

export const EmailHelperModal: React.FC<EmailHelperModalProps> = ({
  isOpen,
  mode,
  toValue,
  ccValue,
  defaultTo,
  defaultCc,
  subject,
  body,
  files,
  savedToFolder = false,
  savedFolderPath = '',
  onSaveRecipients,
  onLog,
  onClose,
}) => {
  const [to, setTo] = useState(toValue);
  const [cc, setCc] = useState(ccValue);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [ccNotice, setCcNotice] = useState(false);
  const [attachmentNote, setAttachmentNote] = useState<string>('');
  const [zipping, setZipping] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTo(toValue);
      setCc(ccValue);
      setCcNotice(false);
      setAttachmentNote('');
    }
  }, [isOpen, toValue, ccValue]);

  if (!isOpen) return null;

  const accent = mode === 'ser' ? 'var(--theme-acc2)' : 'var(--theme-acc3)';
  const title = mode === 'ser' ? 'SER Outlook Web Email Helper' : 'WER Outlook Web Email Helper';

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onLog(`Copied ${key} to clipboard`, 'info');
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      onLog('Clipboard write failed — copy manually from field', 'warn');
    }
  };

  const sendFilesToDownloadsTray = () => {
    files.forEach((f, idx) => {
      setTimeout(() => {
        triggerBlobDownload(f.blob, f.fileName);
      }, idx * 180);
    });
    setAttachmentNote(
      `Sent all ${files.length} files to your browser's Downloads tray (top-right corner). Drag them straight from that tray into Outlook Web.`
    );
    onLog(`Sent ${files.length} ${mode.toUpperCase()} attachment(s) to Downloads tray`, 'info');
  };

  const handleOpenOutlookWeb = async () => {
    const cleanTo = extractPlainEmails(to).join(',');
    const cleanCcList = extractPlainEmails(cc);
    const cleanCcComma = cleanCcList.join(',');
    const cleanCcSemicolon = cleanCcList.join('; ');

    // Keep CC copied silently as a backup in case a tenant policy strips mailtouri parameters.
    if (cleanCcSemicolon) {
      try {
        await navigator.clipboard.writeText(cleanCcSemicolon);
      } catch {
        // Ignore clipboard denial; the inline notice still offers a one-click Copy CC button.
      }
      setCcNotice(true);
    }

    // Use Microsoft's official mailtouri protocol-handler parameter on deeplink/compose,
    // which natively parses RFC 6068 mailto: fields including `cc`, `to`, `subject`, and `body`.
    const innerParams = [
      cleanCcComma ? `cc=${cleanCcComma}` : '',
      `subject=${encodeURIComponent(subject)}`,
      `body=${encodeURIComponent(body).replace(/%0A/g, '%0D%0A')}`,
    ]
      .filter(Boolean)
      .join('&');

    const mailtoUri = `mailto:${cleanTo}${innerParams ? `?${innerParams}` : ''}`;
    const composeUrl = `https://outlook.cloud.microsoft/mail/deeplink/compose?mailtouri=${encodeURIComponent(mailtoUri)}`;

    window.open(composeUrl, '_blank', 'noopener,noreferrer');

    const desktopApi = typeof window !== 'undefined' ? window.desktopAPI : undefined;
    if (desktopApi?.isDesktop && desktopApi.openFolder && savedToFolder && savedFolderPath) {
      const res = await desktopApi.openFolder(savedFolderPath);
      if (res?.ok) {
        setAttachmentNote(
          `Opened your Output Folder window (${savedFolderPath}) with all ${files.length} files ready to drag into Outlook Web.`
        );
      }
    } else if (files.length > 0 && !savedToFolder) {
      sendFilesToDownloadsTray();
    } else if (savedToFolder) {
      setAttachmentNote(
        `All ${files.length} files are saved in ${savedFolderPath}. Open that folder in File Explorer to drag them in, or click Put in Downloads Tray.`
      );
    }

    onLog(
      `Launched Outlook Web compose for ${mode.toUpperCase()} via mailtouri (TO, CC, Subject & Body)`,
      'success'
    );
  };

  const handleDownloadAllZip = async () => {
    if (files.length === 0) return;
    setZipping(true);
    try {
      const zip = await bundleFilesAsZip(
        files,
        `URC_${mode.toUpperCase()}_Attachments_${new Date().toISOString().slice(0, 10)}.zip`
      );
      triggerBlobDownload(zip.blob, zip.fileName);
      onLog(`Downloaded attachment bundle (${files.length} files)`, 'success');
    } finally {
      setZipping(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in">
      <div
        className="flex w-[720px] h-[680px] flex-col overflow-hidden rounded-3xl border shadow-2xl animate-fade-in"
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          color: 'var(--theme-text)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-6 py-4"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-2xl text-white shadow-md"
              style={{ backgroundColor: accent }}
            >
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold">{title}</h3>
              <p className="text-xs" style={{ color: 'var(--theme-sub)' }}>
                Persistent TO/CC recipients, Outlook Web compose, and attachment bundle
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl p-2 transition-all hover:bg-white/10 hover:scale-105 active:scale-95"
            aria-label="Close email helper"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-6 animate-fade-in">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenOutlookWeb}
              className="btn-3d inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-white"
              style={{ backgroundColor: accent }}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open Outlook Web Compose
            </button>
            <button
              type="button"
              onClick={handleDownloadAllZip}
              disabled={zipping || files.length === 0}
              className="btn-3d inline-flex items-center gap-2 border px-4 py-2.5 text-xs font-bold disabled:opacity-50"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              <Package className="h-3.5 w-3.5" />
              {zipping ? 'Packaging ZIP...' : `Download All Attachments (${files.length})`}
            </button>
            <button
              type="button"
              onClick={() =>
                copyText('All Fields', `TO: ${to}\nCC: ${cc}\nSUBJECT: ${subject}\n\n${body}`)
              }
              className="btn-3d inline-flex items-center gap-1.5 border px-3.5 py-2.5 text-xs font-bold"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              {copiedKey === 'All Fields' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              Copy All
            </button>
          </div>

          {(ccNotice || attachmentNote) && (
            <div className="space-y-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              {ccNotice && (
                <div className="flex items-center justify-between gap-2">
                  <span>
                    Opened Outlook Web Compose via Microsoft&apos;s <code className="font-mono-tabular">mailtouri</code> link to pre-fill TO, CC, Subject &amp; Body (CC also copied as backup).
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText('CC', extractPlainEmails(cc).join('; '))}
                    className="btn-3d shrink-0 rounded-xl border border-amber-400/50 px-2.5 py-1 text-[11px] font-bold"
                  >
                    {copiedKey === 'CC' ? 'Copied!' : 'Copy CC'}
                  </button>
                </div>
              )}
              {attachmentNote && (
                <div
                  className={`flex items-center justify-between gap-2 text-[11px] text-amber-100 ${
                    ccNotice ? 'border-t border-amber-400/25 pt-2' : ''
                  }`}
                >
                  <span>{attachmentNote}</span>
                  {savedToFolder && files.length > 0 && (
                    <button
                      type="button"
                      onClick={sendFilesToDownloadsTray}
                      className="btn-3d shrink-0 rounded-xl border border-amber-400/50 px-2.5 py-1 text-[11px] font-bold"
                    >
                      Put in Downloads Tray
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--theme-sub)' }}>
                TO Recipients
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="flex-1 rounded-2xl border px-3.5 py-2.5 text-xs outline-none shadow-inner"
                  style={{
                    backgroundColor: 'var(--theme-input)',
                    borderColor: 'var(--theme-border)',
                    color: 'var(--theme-text)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => copyText('TO', to)}
                  className="btn-3d inline-flex items-center gap-1.5 border px-3.5 py-2.5 text-xs font-bold"
                  style={{ borderColor: 'var(--theme-border)' }}
                >
                  {copiedKey === 'TO' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  Copy
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--theme-sub)' }}>
                CC Recipients
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  className="flex-1 rounded-2xl border px-3.5 py-2.5 text-xs outline-none shadow-inner"
                  style={{
                    backgroundColor: 'var(--theme-input)',
                    borderColor: 'var(--theme-border)',
                    color: 'var(--theme-text)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => copyText('CC', cc)}
                  className="btn-3d inline-flex items-center gap-1.5 border px-3.5 py-2.5 text-xs font-bold"
                  style={{ borderColor: 'var(--theme-border)' }}
                >
                  {copiedKey === 'CC' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  Copy
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onSaveRecipients(to.trim(), cc.trim());
                  onLog(`${mode.toUpperCase()} email recipients saved`, 'success');
                }}
                className="btn-3d inline-flex items-center gap-1.5 border px-3.5 py-2 text-xs font-bold"
                style={{ borderColor: 'var(--theme-border)' }}
              >
                <Save className="h-3.5 w-3.5" />
                Save TO/CC
              </button>
              <button
                type="button"
                onClick={() => {
                  setTo(defaultTo);
                  setCc(defaultCc);
                  onSaveRecipients(defaultTo, defaultCc);
                  onLog(`${mode.toUpperCase()} recipients reset to default`, 'info');
                }}
                className="btn-3d inline-flex items-center gap-1.5 border px-3.5 py-2 text-xs font-bold"
                style={{ borderColor: 'var(--theme-border)' }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Default
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--theme-sub)' }}>
                Subject
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={subject}
                  className="flex-1 rounded-2xl border px-3.5 py-2.5 text-xs outline-none shadow-inner"
                  style={{
                    backgroundColor: 'var(--theme-input)',
                    borderColor: 'var(--theme-border)',
                    color: 'var(--theme-text)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => copyText('Subject', subject)}
                  className="btn-3d inline-flex items-center gap-1.5 border px-3.5 py-2.5 text-xs font-bold"
                  style={{ borderColor: 'var(--theme-border)' }}
                >
                  {copiedKey === 'Subject' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  Copy
                </button>
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold" style={{ color: 'var(--theme-sub)' }}>
                  Email Body
                </label>
                <button
                  type="button"
                  onClick={() => copyText('Body', body)}
                  className="inline-flex items-center gap-1 text-xs font-bold hover:underline"
                  style={{ color: 'var(--theme-glow)' }}
                >
                  {copiedKey === 'Body' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  Copy Body
                </button>
              </div>
              <textarea
                readOnly
                rows={5}
                value={body}
                className="w-full rounded-2xl border p-3.5 text-xs leading-relaxed outline-none shadow-inner"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                }}
              />
            </div>

            <div>
              <div className="mb-2 text-xs font-semibold" style={{ color: 'var(--theme-sub)' }}>
                Staged Attachments ({files.length})
              </div>
              <div
                className="divide-y rounded-2xl border shadow-inner overflow-hidden"
                style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
              >
                {files.map((f) => (
                  <div key={f.fileName} className="flex items-center justify-between px-4 py-2.5 text-xs">
                    <span className="truncate font-medium">{f.fileName}</span>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono-tabular" style={{ color: 'var(--theme-sub)' }}>
                        {f.sizeLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => triggerBlobDownload(f.blob, f.fileName)}
                        className="btn-3d inline-flex items-center gap-1 px-3 py-1 text-xs font-bold text-white rounded-xl"
                        style={{ backgroundColor: accent }}
                      >
                        <Download className="h-3.5 w-3.5" />
                        Save
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div
          className="flex justify-end border-t px-6 py-4"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="btn-3d rounded-2xl border px-6 py-2.5 text-xs font-bold"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            Close Helper
          </button>
        </div>
      </div>
    </div>
  );
};
