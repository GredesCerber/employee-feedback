import type * as Leaflet from 'leaflet';

type Point = { latitude: number; longitude: number };

/** Подложка карты. Отдельный файл, потому что демо-сборка рисует схему сама и не обращается к чужому серверу. */
export function addMapLayer(L: typeof Leaflet, map: Leaflet.Map, onError: () => void): void {
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' });
  tiles.on('tileerror', onError);
  tiles.addTo(map);
}

/** Адрес точки на большой карте; undefined — ссылки нет. */
export const mapPointUrl = ({ latitude, longitude }: Point): string | undefined =>
  `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=15/${latitude}/${longitude}`;
