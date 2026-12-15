const filters = document.querySelector('.filters');
if (filters) {
  filters.hidden = false;
  const buttons = [...filters.querySelectorAll('button')];
  for (const button of buttons)
    button.onclick = () => {
      for (const item of buttons) item.setAttribute('aria-pressed', String(button === item));
      document.querySelector('.feed').classList.toggle('filtered', button !== buttons[0]);
      for (const story of document.querySelectorAll('.feed .story'))
        story.hidden = button !== buttons[0] && story.dataset.topic !== button.textContent;
    };
}
const copy = document.querySelector('#copy');
if (copy && navigator.clipboard) {
  copy.hidden = false;
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      copy.textContent = 'Lien copié ✓';
      setTimeout(() => (copy.textContent = 'Copier le lien ↗'), 2000);
    } catch {
      copy.textContent = 'Copiez l’adresse du navigateur';
    }
  };
}
const checklist = document.querySelector('.prose fieldset:not(.tool)');
if (checklist) {
  const progress = () => {
    const checked = checklist.querySelectorAll(':checked').length;
    const total = checklist.querySelectorAll('input').length;
    checklist.querySelector('output').textContent =
      checked === total ? 'Vérification terminée' : checked + ' / ' + total + ' étapes validées';
  };
  checklist.onchange = progress;
  progress();
}
const toc = [...document.querySelectorAll('.reading nav a[href^="#"]')];
if (toc.length) {
  const sections = toc.map((link) => document.getElementById(link.hash.slice(1)));
  let current,
    scheduled = false;
  function sync() {
    scheduled = false;
    const index = sections.findLastIndex(
      (section) => section.getBoundingClientRect().top <= Math.min(innerHeight * 0.25, 160),
    );
    const active = toc[Math.max(index, 0)];
    if (active === current) return;
    current?.removeAttribute('aria-current');
    current = active;
    active.setAttribute('aria-current', 'location');
    const nav = active.parentElement;
    if (nav.scrollHeight > nav.clientHeight) {
      const top = active.offsetTop - nav.scrollTop;
      if (top < 0 || top + active.offsetHeight > nav.clientHeight)
        nav.scrollTop = active.offsetTop - nav.clientHeight / 2;
    }
  }
  sync();
  window.addEventListener(
    'scroll',
    () => {
      if (!scheduled) {
        scheduled = true;
        requestAnimationFrame(sync);
      }
    },
    { passive: true },
  );
}
for (const tool of document.querySelectorAll('[data-tool]')) {
  const result = tool.querySelector('output');
  const fields = tool.elements;
  function refresh() {
    if ([...tool.querySelectorAll('input')].some((input) => !input.value || !input.validity.valid)) {
      result.textContent = 'Indiquez une valeur valide dans chaque champ.';
      return;
    }
    if (tool.dataset.tool === 'reprise') {
      const [target, message] = {
        mac: ['#mac', 'Exportez les liens, puis les Easels.'],
        windows: ['#windows', 'Enregistrez la liste des Spaces et des onglets depuis les réglages avancés.'],
        md: ['#markdown', 'Ouvrez le document avec un éditeur de texte et retrouvez un lien par Space.'],
        zip: ['#easels', 'Décompressez le dossier complet et ouvrez index.html.'],
        old: [
          '#reprise',
          'Préservez les fichiers de la session d’origine et recensez les copies disponibles.',
        ],
      }[fields.source.value];
      result.textContent = message;
      tool.querySelector('a').setAttribute('href', target);
    } else if (tool.dataset.tool === 'temps') {
      const gain = fields.gain.valueAsNumber * fields.frequency.valueAsNumber;
      const cost = fields.setup.valueAsNumber * 60;
      const days = Math.ceil(cost / gain);
      result.textContent = !cost
        ? 'Aucun surcoût de préparation.'
        : !gain
          ? 'Aucun gain quotidien pour compenser la préparation.'
          : `Temps récupéré en ${days.toLocaleString('fr-FR')} jour${days > 1 ? 's travaillés' : ' travaillé'} · ${gain.toLocaleString('fr-FR')} secondes gagnées par jour.`;
    } else {
      result.textContent =
        fields.state.value !== 'ordinary'
          ? 'Conservé tant qu’il reste dans cet état.'
          : fields.hours.valueAsNumber > Number(fields.limit.value)
            ? 'Éligible au prochain passage du nettoyage.'
            : 'Conservé pour le moment. Le délai n’est pas dépassé.';
    }
  }
  tool.hidden = false;
  tool.addEventListener('input', refresh);
  refresh();
}
