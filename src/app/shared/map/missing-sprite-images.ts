import type { Map } from 'maplibre-gl';

// Some provider styles resolve a POI to "office" or to a blank sprite name.
export function addMissingSpriteImages(map: Map): void {
  map.on('styleimagemissing', ({ id }) => {
    if (map.hasImage(id)) return;
    if (id === ' ' || (id.length > 0 && !id.trim())) {
      map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
    } else if (id === 'office') {
      const pixels = [
        '........', '..####..', '..#..#..', '..####..',
        '..#..#..', '..####..', '..#..#..', '.######.'
      ].join('');
      const data = new Uint8Array(8 * 8 * 4);
      for (let index = 0; index < pixels.length; index++) {
        if (pixels[index] === '#') data[index * 4 + 3] = 255;
      }
      map.addImage(id, { width: 8, height: 8, data }, { sdf: true });
    }
  });
}
