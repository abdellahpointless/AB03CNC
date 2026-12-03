import { describe, expect, it } from 'vitest';
// Read back by a real ZIP reader (exceljs' own dependency): what the operator's computer will do with the file.
import JSZip from 'jszip';
import { uniqueNames, zipStore } from '../src/lib/zip';

describe('several programs as one ZIP download', () => {
  it('a ZIP reader gets every file back, byte for byte', async () => {
    const files = [
      { name: 'TEIL-1.nc', text: '%\nO0001\nG00 X0. Y0.\nM30\n%\n' },
      { name: 'PLATTE Ø8.nc', text: '(SCHLÜSSEL)\nG01 X1.5 F300.\n' },
      { name: 'leer.nc', text: '' },
    ];
    const zip = await JSZip.loadAsync(await zipStore(files, new Date(2026, 11, 3, 14, 30, 8)).arrayBuffer(), { checkCRC32: true });
    expect(Object.keys(zip.files)).toEqual(files.map((f) => f.name));
    for (const f of files) expect(await zip.file(f.name)!.async('string')).toBe(f.text);
    expect(zip.file('TEIL-1.nc')!.date).toEqual(new Date(2026, 11, 3, 14, 30, 8));
  });

  it('two programs of the same name both stay, the second numbered', async () => {
    expect(uniqueNames(['A.nc', 'a.NC', 'A.nc', 'B', 'B'])).toEqual(['A.nc', 'a (2).NC', 'A (3).nc', 'B', 'B (2)']);
    const zip = await JSZip.loadAsync(await zipStore([{ name: 'A.nc', text: 'one' }, { name: 'A.nc', text: 'two' }]).arrayBuffer());
    expect(await zip.file('A.nc')!.async('string')).toBe('one');
    expect(await zip.file('A (2).nc')!.async('string')).toBe('two');
  });
});
