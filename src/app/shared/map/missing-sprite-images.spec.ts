import type { Map } from 'maplibre-gl';
import { addMissingSpriteImages } from './missing-sprite-images';

describe('MapLibre missing sprites', () => {
  it('fills office and whitespace without replacing an existing sprite', () => {
    const addImage = jasmine.createSpy('addImage');
    let missing!: (event: { id: string }) => void;
    const map = {
      on: (_type: string, listener: typeof missing) => { missing = listener; },
      hasImage: (id: string) => id === 'existing',
      addImage
    } as unknown as Map;
    addMissingSpriteImages(map);
    for (const id of ['office', ' ', 'existing', 'unrelated']) missing({ id });
    expect(addImage.calls.count()).toBe(2);
    const [[office, officeImage], [blank, blankImage]] = addImage.calls.allArgs();
    expect(office).toBe('office');
    expect(officeImage.data.some((byte: number) => byte === 255)).toBeTrue();
    expect(blank).toBe(' ');
    expect([...blankImage.data]).toEqual([0, 0, 0, 0]);
  });
});
