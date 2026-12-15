import { useEffect, useState, type ChangeEvent } from 'react';

import {
  isNativeProductivityAvailable,
  nativeProductivity,
} from '../../native/nativeProductivity';

function readFileAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read the PDF.'));
    reader.readAsDataURL(file);
  });
}

function PDFSummarizer() {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [message, setMessage] = useState('Select a PDF to preview, mark up, or share.');

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.target.files?.[0] ?? null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(selectedFile);
    setPreviewUrl(selectedFile ? URL.createObjectURL(selectedFile) : '');
    setMessage(selectedFile ? `${selectedFile.name} is ready.` : 'Select a PDF to preview, mark up, or share.');
  };

  const preview = async () => {
    if (!file) return;
    if (!isNativeProductivityAvailable()) {
      window.open(previewUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    try {
      await nativeProductivity.previewDocument({
        base64: await readFileAsBase64(file),
        fileName: file.name,
      });
      setMessage('Opened in the native document preview. Use Markup for supported annotations.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to preview this PDF.');
    }
  };

  const share = async () => {
    if (!file || !isNativeProductivityAvailable()) return;
    try {
      await nativeProductivity.shareDocument({
        base64: await readFileAsBase64(file),
        fileName: file.name,
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to share this PDF.');
    }
  };

  return (
    <div className="card">
      <h1>PDF Summarizer</h1>
      <label>
        PDF document
        <input type="file" accept="application/pdf,.pdf" onChange={handleFile} />
      </label>
      <p role="status">{message}</p>
      {file ? <div className="build-profile-voice-actions">
        <button type="button" onClick={() => void preview()}>Preview PDF</button>
        {isNativeProductivityAvailable() ? (
          <button type="button" onClick={() => void share()}>Share PDF</button>
        ) : null}
      </div> : null}
      {previewUrl && !isNativeProductivityAvailable() ? (
        <iframe title={file?.name ?? 'PDF preview'} src={previewUrl} style={{ width: '100%', minHeight: '65vh', border: 0 }} />
      ) : null}
    </div>
  );
}

export default PDFSummarizer;