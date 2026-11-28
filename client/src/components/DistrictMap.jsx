import { useEffect, useRef } from 'react';
import { Map as GoogleMap, useMap } from '@vis.gl/react-google-maps';
import { MAP_ID } from '../constants';
import { loadGeo } from '../geo';

// Draws the district outline, then zooms to the district with a margin around it.
function District({ district, fit }) {
  const map = useMap();
  const fitRef = useRef(fit); // read at load time, so toggling it never redraws the layers
  fitRef.current = fit;
  useEffect(() => {
    if (!map) return;
    let live = true;
    const outline = new google.maps.Data({ map, style: { clickable: false, strokeColor: '#1a73e8', strokeWeight: 3, fillColor: '#1a73e8', fillOpacity: 0.04 } });
    const { south, west, north, east } = district.bounds;
    const fallback = new google.maps.LatLngBounds({ lat: south, lng: west }, { lat: north, lng: east });

    const show = (b) => {
      const j = b.toJSON();
      const dy = (j.north - j.south) * 0.35, dx = (j.east - j.west) * 0.35;
      // set the new limits first, otherwise the old district's limits can block the move
      map.setOptions({ restriction: { latLngBounds: { north: j.north + dy, south: j.south - dy, east: j.east + dx, west: j.west - dx }, strictBounds: false } });
      if (fitRef.current) map.fitBounds(b, 64);
    };

    loadGeo(district.boundary)
      .then((g) => {
        if (!live) return;
        outline.addGeoJson(g);
        const b = new google.maps.LatLngBounds();
        outline.forEach((f) => f.getGeometry()?.forEachLatLng((ll) => b.extend(ll)));
        show(b.isEmpty() ? fallback : b);
      })
      .catch(() => live && show(fallback));

    return () => { live = false; outline.setMap(null); };
  }, [map, district]);
  return null;
}

export default function DistrictMap({ district, fit = true, onClick, children }) {
  return (
    <div className="gmap">
      <GoogleMap mapId={MAP_ID} defaultBounds={district.bounds} minZoom={8} gestureHandling="greedy" clickableIcons={false} streetViewControl={false} onClick={onClick}>
        <District district={district} fit={fit} />
        {children}
      </GoogleMap>
    </div>
  );
}