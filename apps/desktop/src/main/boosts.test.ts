import { describe, expect, it } from 'vitest';
import { boostFromImport } from './boosts';

describe('boostFromImport', () => {
  it('keeps a style-only boost as it was', () => {
    expect(boostFromImport({ host: 'News.Example', css: 'a{color:red}', enabled: true }, 5)).toMatchObject({
      host: 'news.example',
      css: 'a{color:red}',
      js: '',
      enabled: true,
      updatedAt: 5,
    });
  });

  // A file can come from anyone; script that runs on a site must be switched on by the user.
  it('imports a boost that carries script switched off', () => {
    expect(boostFromImport({ host: 'bank.example', js: 'steal()', enabled: true }, 5)).toMatchObject({
      js: 'steal()',
      enabled: false,
    });
  });

  it('ignores entries without a host and tolerates wrong types', () => {
    expect(boostFromImport({ css: 'x' }, 5)).toBeNull();
    expect(boostFromImport(null, 5)).toBeNull();
    expect(boostFromImport({ host: 'a.example', css: 3, zapped: ['#ad', 7], font: 9 }, 5)).toMatchObject({
      css: '',
      zapped: ['#ad'],
      font: null,
    });
  });
});
