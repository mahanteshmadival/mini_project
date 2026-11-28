import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { checkPhoneLink, startPhoneLink } from '../api';

// Shows a QR code. The phone scans it and sends a photo; this hands the photo (and location, if any) to the form.
export default function PhoneLink({ onPhoto }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [round, setRound] = useState(0); // bump to get a fresh code

  useEffect(() => {
    let live = true, timer;
    setUrl(''); setError('');
    startPhoneLink()
      .then(({ token }) => {
        if (!live) return;
        const base = (import.meta.env?.VITE_PUBLIC_URL || window.location.origin).replace(/\/$/, '');
        setUrl(`${base}/m/${token}`);
        const poll = async () => {
          try {
            const r = await checkPhoneLink(token);
            if (!live) return;
            if (r.status === 'ready') return onPhoto(r);
            timer = setTimeout(poll, 2000);
          } catch (e) {
            if (!live) return;
            if (/expired/i.test(e.message)) { setUrl(''); setError('This code expired. Make a new one.'); } // otherwise a blip: try again
            else timer = setTimeout(poll, 3000);
          }
        };
        timer = setTimeout(poll, 2000);
      })
      .catch((e) => live && setError(e.message));
    return () => { live = false; clearTimeout(timer); };
  }, [round]);

  const onlyThisComputer = /^https?:\/\/(localhost|127\.|\[::1\])/.test(url);
  return (
    <div className="phonelink" role="region" aria-label="Upload from phone">
      {url ? (
        <>
          <QRCodeSVG value={url} size={176} />
          <div>
            <strong>Scan with your phone's camera</strong>
            <p>Choose or take a photo and tap Send. It appears here by itself. The code works once and lasts 10 minutes.</p>
            {onlyThisComputer && <p className="err">This address only works on this computer. Use your computer's network address (see the README, "Upload from phone").</p>}
            <small>{url}</small>
          </div>
        </>
      ) : error ? (
        <div><p className="err">{error}</p><button type="button" className="ghost" onClick={() => setRound((n) => n + 1)}>Make a new code</button></div>
      ) : <p>Making a code…</p>}
    </div>
  );
}
