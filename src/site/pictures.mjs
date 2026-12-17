// Which picture a page shows for each capture of a picture test, from the record the proof tool writes beside them
// (`<run>/artifacts/<proof id>/record.json`). No browser or Node dependency, so it is tested as it runs.
//
// A record's `captures` each carry a name, a screen, the settings it was taken with (its language among them), the
// checks it was put through ({rule, pass, detail}) and its files, as paths relative to the run folder: the full
// picture (`<capture>.png`), a smaller one (`.small.png`) and, when a check failed and could outline what it found,
// the full picture with each problem marked (`.marked.png`).

const kindOf = (file) => {
  if (file.endsWith('.marked.png')) return 'marked';
  if (file.endsWith('.small.png')) return 'small';
  if (file.endsWith('.png')) return 'full';
  return null;
};

/** The words for a screen as a capture names it: "mobile-large-text" is "mobile, large text". */
export function screenLabel(screen) {
  const [first, ...rest] = String(screen ?? '').split('-');
  const tail = rest.join(' ');
  return tail ? `${first}, ${tail}` : first;
}

/** The URL a picture of a run is read from: the run folder joined with a path the record gives relative to it. */
export function pictureUrl(base, run, file) {
  return `${base.replace(/\/$/, '')}/${run}/${file.split('/').map(encodeURIComponent).join('/')}`;
}

/**
 * The captures of one record as the page shows them, the failed ones first. Each gives its label (its screen and
 * language), whether it failed and the checks that failed, the file to show as its thumbnail and the file a click
 * opens. A failed capture shows its marked picture when it has one; a capture that passed shows the small one.
 */
export function captureViews(record) {
  const views = (record?.captures ?? []).map((c, order) => {
    const files = {};
    for (const f of c.files ?? []) {
      const kind = kindOf(f.file ?? '');
      if (kind && !files[kind]) files[kind] = f.file;
    }
    const failures = (c.checks ?? []).filter((k) => k.pass === false).map((k) => ({ rule: k.rule, detail: k.detail ?? '' }));
    const failed = failures.length > 0 || c.pass === false;
    const language = c.settings?.language ?? null;
    const label = [screenLabel(c.screen ?? c.name), language, c.settings?.scheme].filter(Boolean).join(' · ');
    const shown = failed && files.marked ? files.marked : files.small ?? files.full ?? files.marked ?? null;
    const opens = failed && files.marked ? files.marked : files.full ?? shown;
    return { name: c.name, label, language, screen: c.screen ?? null, failed, failures, thumb: shown, full: opens, marked: failed && !!files.marked, order };
  });
  return views
    .filter((v) => v.thumb)
    .sort((a, b) => Number(b.failed) - Number(a.failed) || a.order - b.order)
    .map(({ order, ...v }) => v);
}

/** Tests in the order a page lists them: the failed first, then the skipped, then those that passed. */
export function failuresFirst(tests) {
  const rank = { fail: 0, skip: 1, pass: 2 };
  return tests.map((t, i) => [t, i]).sort(([a, i], [b, j]) => (rank[a.outcome] ?? 1) - (rank[b.outcome] ?? 1) || i - j).map(([t]) => t);
}
