import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { APIProvider } from '@vis.gl/react-google-maps';
import App from './App.jsx';
import { AuthProvider } from './auth.jsx';
import PhonePage from './components/PhonePage.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import './styles.css';

// /m/<code> is the page a phone opens after scanning the QR code: no login and no map needed there
const phone = window.location.pathname.match(/^\/m\/([a-f0-9]{32})\/?$/);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary label="CivicTrack">
    {phone ? (
      <PhonePage token={phone[1]} />
    ) : (
      <APIProvider apiKey={import.meta.env.VITE_GOOGLE_MAPS_KEY ?? ''} region="IN">
        <AuthProvider><App /></AuthProvider>
      </APIProvider>
    )}
    </ErrorBoundary>
  </StrictMode>
);
