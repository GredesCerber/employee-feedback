import type * as Leaflet from 'leaflet';
import { readStoredLocale } from '../../src/i18n/locale';
import './mapLayer.css';

const notes = { ru: 'Демо: схема вместо карты', en: 'Demo: a sketch instead of a map', kk: 'Демо: картаның орнына сызба' };
const cities: [name: string, latitude: number, longitude: number][] = [
  ['Astana', 51.17, 71.43], ['Almaty', 43.24, 76.9], ['Shymkent', 42.32, 69.59], ['Aktobe', 50.28, 57.17],
  ['Karaganda', 49.8, 73.1], ['Atyrau', 47.11, 51.92], ['Pavlodar', 52.29, 76.97], ['Oskemen', 49.95, 82.62],
];

/** Вместо плиток OpenStreetMap — сетка и несколько городов, нарисованные в браузере: адрес посетителя никому не уходит. */
export function addMapLayer(L: typeof Leaflet, map: Leaflet.Map): void {
  const Sketch = L.GridLayer.extend({
    createTile() {
      const tile = document.createElement('div');
      tile.className = 'demo-map-tile';
      return tile;
    },
  }) as new (options: Leaflet.GridLayerOptions) => Leaflet.GridLayer;
  new Sketch({ maxZoom: 19, attribution: notes[readStoredLocale()] }).addTo(map);
  for (const [name, latitude, longitude] of cities) {
    L.circleMarker([latitude, longitude], { radius: 3, interactive: false, className: 'demo-map-city' })
      .bindTooltip(name, { permanent: true, direction: 'right', className: 'demo-map-label', offset: [4, 0] }).addTo(map);
  }
}

export const mapPointUrl = (): string | undefined => undefined;
