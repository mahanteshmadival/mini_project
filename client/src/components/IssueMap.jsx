import { useEffect, useMemo } from 'react';
import { AdvancedMarker, Pin, useMap } from '@vis.gl/react-google-maps';
import { TYPES, heat } from '../constants';
import { flyTo, groupNearby, validPos } from '../geo';
import DistrictMap from './DistrictMap';

const FOCUS_ZOOM = 17; // street level: close enough to see exactly where the issue is
const GAP = 38;        // px between pins that share a spot
const PER_ROW = 6;

// `tick` changes every time the user asks to see an issue, so re-opening the same one re-centres the map
function PanTo({ lat, lng, tick }) {
  const map = useMap();
  useEffect(() => {
    if (map && validPos(lat, lng)) flyTo(map, lat, lng, FOCUS_ZOOM);
  }, [map, lat, lng, tick]);
  return null;
}

// Pins on the same spot are spread in screen pixels (so they stay apart at every zoom level): a row, then more rows above it
const spread = (k, n) => {
  const row = Math.floor(k / PER_ROW), inRow = Math.min(PER_ROW, n - row * PER_ROW);
  return { x: ((k % PER_ROW) - (inRow - 1) / 2) * GAP, y: -row * 46 };
};

export default function IssueMap({ district, issues, selectedId, focus, onSelect }) {
  const sel = issues.find((i) => i._id === selectedId);
  const groups = useMemo(
    () => groupNearby(
      issues.filter((i) => validPos(i.location?.coordinates?.[1], i.location?.coordinates?.[0])) // bad data must not take the whole map down
        .sort((a, b) => b.score - a.score || new Date(a.createdAt) - new Date(b.createdAt)),
      (i) => [i.location.coordinates[1], i.location.coordinates[0]]
    ),
    [issues]
  );
  return (
    <DistrictMap district={district} fit={!sel}>
      <PanTo lat={sel?.location.coordinates[1]} lng={sel?.location.coordinates[0]} tick={focus} />
      {groups.flatMap((g) => g.items.map((i, k) => {
        const [lng, lat] = i.location.coordinates;
        const t = TYPES[i.type], h = heat(i.score), active = i._id === selectedId, { x, y } = spread(k, g.items.length);
        return (
          <AdvancedMarker
            key={i._id}
            position={{ lat, lng }}
            title={`${i.title} (${h.label}, ${i.count} reports)`}
            zIndex={active ? 10000 : i.score}
            onClick={() => onSelect(i._id)}
          >
            {/* pin colour = priority (white, green, yellow, red); icon = issue type */}
            <div style={{ transform: `translate(${x}px, ${y}px)` }}>
              <Pin background={h.color} borderColor={h.border} glyph={t.icon} scale={active ? 1.5 : h.scale} />
            </div>
          </AdvancedMarker>
        );
      }))}
    </DistrictMap>
  );
}