import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MapPicker, type LocationPoint } from '../src/features/MapPicker';

// jsdom не рисует карту: проверяем, какой вид компонент просит у Leaflet.
const leaflet = vi.hoisted(() => ({ zoom: 0, views: [] as [number, number, number][], click: undefined as undefined | ((event: unknown) => void) }));
vi.mock('leaflet', () => {
  const chain = () => ({ addTo: () => chain(), on: () => undefined, setLatLng: () => undefined, remove: () => undefined });
  const map = {
    setView([lat, lng]: [number, number], zoom: number) { leaflet.zoom = zoom; leaflet.views.push([lat, lng, zoom]); return map; },
    getZoom: () => leaflet.zoom,
    on: (_name: string, handler: (event: unknown) => void) => { leaflet.click = handler; },
    remove: () => undefined,
  };
  return { map: () => map, control: { zoom: chain }, tileLayer: chain, marker: chain, divIcon: () => ({}) };
});
beforeEach(() => { leaflet.zoom = 0; leaflet.views = []; vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0'); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const settle = () => act(async () => { await vi.dynamicImportSettled(); });

it('без точки карта открывается на всём Казахстане, а выбранную точку показывает крупнее', async () => {
  const onChange = vi.fn<(value: LocationPoint | undefined) => void>();
  const { rerender } = render(<MapPicker onChange={onChange} />); await settle();
  const [lat, lng, zoom] = leaflet.views[0]!;
  expect(lat).toBeGreaterThan(41); expect(lat).toBeLessThan(55);
  expect(lng).toBeGreaterThan(47); expect(lng).toBeLessThan(87);
  expect(zoom).toBeLessThan(6);
  act(() => leaflet.click!({ latlng: { wrap: () => ({ lat: 43.24, lng: 76.9 }) } }));
  expect(onChange).toHaveBeenCalledWith({ latitude: 43.24, longitude: 76.9 });
  rerender(<MapPicker onChange={onChange} value={{ latitude: 43.24, longitude: 76.9 }} />); await settle();
  expect(leaflet.views.at(-1)).toEqual([43.24, 76.9, 11]);
  // Уже приближенная карта при новой точке не отдаляется.
  leaflet.zoom = 16;
  rerender(<MapPicker onChange={onChange} value={{ latitude: 43.25, longitude: 76.91 }} />); await settle();
  expect(leaflet.views.at(-1)).toEqual([43.25, 76.91, 16]);
  // Отдалённая вручную карта при поправке точки тоже остаётся как есть.
  leaflet.zoom = 7;
  rerender(<MapPicker onChange={onChange} value={{ latitude: 43.3, longitude: 76.95 }} />); await settle();
  expect(leaflet.views.at(-1)).toEqual([43.3, 76.95, 7]);
});

it('сохранённая точка открывается сразу на своём месте', async () => {
  render(<MapPicker readOnly value={{ latitude: 51.13, longitude: 71.43 }} />); await settle();
  expect(leaflet.views).toEqual([[51.13, 71.43, 15]]);
});
