import { describe, expect, it } from 'vitest';
import { isDangerousDownload } from './downloadRisk';

describe('isDangerousDownload', () => {
  it('holds programs and installers', () => {
    for (const name of ['setup.exe', 'App.DMG', 'tool.pkg', 'run.sh', 'a.bat', 'x.ps1', 'lib.jar', 'a.msi'])
      expect(isDangerousDownload(name), name).toBe(true);
  });

  it('holds files that start a program or change the system when opened', () => {
    for (const name of [
      'invoice.lnk',
      'link.url',
      'x.scf',
      'macro.wsf',
      'disk.iso',
      'job.terminal',
      'do.scpt',
      'flow.workflow',
      'go.inetloc',
      'wifi.mobileconfig',
      'entry.desktop',
      'panel.cpl',
      'help.chm',
    ])
      expect(isDangerousDownload(name), name).toBe(true);
  });

  it('is not fooled by trailing dots or spaces, which Windows drops', () => {
    expect(isDangerousDownload('setup.exe.')).toBe(true);
    expect(isDangerousDownload('setup.exe  ')).toBe(true);
    expect(isDangerousDownload('photo.jpg.exe')).toBe(true);
  });

  it('lets documents, media and archives through', () => {
    for (const name of ['report.pdf', 'photo.jpg', 'song.mp3', 'data.csv', 'notes.txt', 'src.zip', 'exe', ''])
      expect(isDangerousDownload(name), name).toBe(false);
    expect(isDangerousDownload('setup.exe.pdf')).toBe(false);
  });
});
