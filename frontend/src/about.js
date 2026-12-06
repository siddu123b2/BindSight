// The About page: BindSight World.
//
// Every figure quoted here comes from the supplied paper, "PerceiverCPI with a Dual-Engine
// Architecture for Binding Affinity Prediction and Structural Inspection", and the table
// reference is named beside each one. Nothing is rounded, restated in another unit, or
// averaged on the way here.
//
// The comparison chart is the exception: it is drawn from /api/models at run time, so the
// baseline and published figures a reader sees are the ones the running backend holds.
//
// Two numbers deliberately absent: a validation curve, because only its first and minimum
// points are recorded in the paper and drawing a line between two points would invent the
// 149 in between; and any five-fold KIBA summary, because the paper does not report one.

const PAPER = '/PerceiverCPI_IEEE.pdf'

// Table I, "Recorded fold-0 partition sizes", with the scale and reading note for each set.
const DATASETS = {
  davis: {
    name: 'Davis', unit: 'pKd', task: 'Dissociation affinity',
    copy: 'A dissociation-affinity prediction task. Interpret its output using the Davis '
      + "model's documented label transformation and checkpoint metadata.",
    split: {train: 15641, val: 3799, test: 1148},
    note: 'Davis records "no binding detected" as exactly 5.0, so a large share of its labels '
      + 'sit on the floor of the scale rather than describing a measured weak interaction.',
  },
  kiba: {
    name: 'KIBA', unit: 'KIBA score', task: 'Integrated bioactivity',
    copy: 'An integrated bioactivity score combining information from different assay types. '
      + 'Its numerical scale must not be treated as a direct Kd or Ki measurement.',
    split: {train: 61382, val: 15346, test: 4423},
    note: 'A KIBA score is a constructed quantity. Compare KIBA values with other KIBA values '
      + 'and nothing else.',
  },
  metz: {
    name: 'Metz', unit: 'pKi', task: 'Inhibition affinity',
    copy: 'An inhibition-affinity prediction task. Interpret its output using the Metz '
      + "model's documented label transformation and checkpoint metadata.",
    split: {train: 18625, val: 4656, test: 1290},
    note: 'The paper applies the same pharmacology convention to Metz as to Davis. That '
      + 'threshold choice is the project’s own, not a published cut-off.',
  },
}

// Table II, "Present affinity engine test results". Single fold, quoted at the paper's precision.
const RESULTS = [
  ['Davis', '0.7161', '0.8462', '0.6222'],
  ['KIBA', '0.5747', '0.7581', '0.5651'],
  ['Metz', '0.7620', '0.8729', '0.6337'],
]

// Section VI-D. Only the first recorded validation value and the selected minimum exist in the
// paper's text, so only those two points are drawn.
const CHECKPOINTS = [
  {name: 'Davis', first: 0.948141, best: 0.414420, epoch: 143},
  {name: 'KIBA', first: 0.846236, best: 0.264728, epoch: 140},
  {name: 'Metz', first: 0.884893, best: 0.435637, epoch: 145},
]

// Table V, transcribed by the paper from the project report it cites.
const FIVE_FOLD = [
  ['Davis', '0.740 ± 0.193', '0.595 ± 0.040'],
  ['Metz', '0.887 ± 0.148', '0.613 ± 0.022'],
]

// Table VI, over Davis novel-pair test queries.
const RESOLUTION = [
  ['Exact compound–protein complex', 3, 'exact'],
  ['Same target, different ligand', 57, 'target'],
  ['Same compound, different target', 14, 'compound'],
  ['No indexed match; docking fallback', 26, 'fallback'],
]

const STEPS = [
  ['Choose a dataset', 'Select Davis, KIBA or Metz and its prediction scale.',
    '<circle cx="18" cy="18" r="13"/><path d="M18 5v26M5 18h26"/>'],
  ['Provide a molecular pair', 'Enter a compound SMILES string and a protein sequence.',
    '<path d="M7 24h8l4-12h10"/><circle cx="7" cy="24" r="3.5"/><circle cx="29" cy="12" r="3.5"/>'
    + '<circle cx="18.5" cy="12.5" r="2.5"/>'],
  ['Run the available engines', 'Request an affinity prediction and a structural inspection.',
    '<rect x="4" y="9" width="12" height="18" rx="2"/><rect x="20" y="9" width="12" height="18" rx="2"/>'
    + '<path d="M16 18h4"/>'],
  ['Read the evidence', 'Interpret the estimate, inspect any pose, and check where it came from.',
    '<path d="M4 18s5-8 14-8 14 8 14 8-5 8-14 8-14-8-14-8Z"/><circle cx="18" cy="18" r="4.5"/>'],
]

const GLOSSARY = {
  MSE: 'Mean squared error. Lower is better, within one dataset and protocol.',
  CI: 'Concordance index. How often the model orders a pair of measurements the same way the laboratory did.',
}

const term = word => `<abbr tabindex="0" title="${GLOSSARY[word]}">${word}</abbr>`
const count = n => n.toLocaleString('en-GB')

/* ------------------------------------------------------------------ sections ---- */

const splitBar = ({train, val, test}) => {
  const total = train + val + test
  const part = (n, cls, label) => `<span class="bw-part bw-${cls}" style="flex:${n}">`
    + `<em>${label}</em><b>${count(n)}</b></span>`
  return `<div class="bw-split" role="img" aria-label="Training ${count(train)}, validation `
    + `${count(val)}, test ${count(test)} pairs, ${count(total)} in total.">`
    + part(train, 'train', 'Train') + part(val, 'val', 'Validation') + part(test, 'test', 'Test')
    + '</div>'
}

const datasetPanel = key => {
  const d = DATASETS[key]
  return `<h3>${d.name} <span>${d.unit}</span></h3><p>${d.copy}</p>
   <p class="bw-dim">${d.note}</p>
   <p class="bw-label">Recorded fold-0 partitions <a href="${PAPER}#page=5">Table I</a></p>
   ${splitBar(d.split)}
   <p class="bw-dim">Validation selects the checkpoint; the held-out test set then scores the
    model that was selected. These are the partitions of one recorded fold, not the sizes of
    the public datasets.</p>`
}

// The paper records two validation values per dataset: the first logged epoch and the minimum
// that was loaded for testing. Nothing between them is published, so the figure shows the two
// values and the distance between them, and draws no curve it cannot support.
const checkpointPlot = () => `<div class="bw-ck">${CHECKPOINTS.map(c => {
  const cut = (1 - c.best / c.first) * 100
  return `<figure class="bw-drop">
    <figcaption>${c.name}</figcaption>
    <div class="bw-track" role="img" aria-label="${c.name}: validation MSE ${c.first.toFixed(3)}
      at the first recorded epoch and ${c.best.toFixed(3)} at epoch ${c.epoch}, the checkpoint
      that was loaded, a reduction of ${cut.toFixed(1)} per cent.">
      <span class="bw-bar bw-from" style="width:100%"></span>
      <span class="bw-bar bw-to" style="width:${(c.best / c.first) * 100}%"></span>
    </div>
    <dl class="bw-dropvals">
      <div><dt>First recorded</dt><dd>${c.first.toFixed(3)}</dd></div>
      <div><dt>Epoch ${c.epoch}, loaded</dt><dd class="bw-best">${c.best.toFixed(3)}</dd></div>
    </dl>
    <p class="bw-cut">&minus;${cut.toFixed(1)}% validation MSE</p>
  </figure>`
}).join('')}</div>`

// Three reference points per dataset, all read from /api/models at run time rather than typed
// in here: the error of always answering with the training mean, this build's error, and the
// published Perceiver CPI error. Comparison is within a dataset only - the bars of one row
// share a scale, and rows do not.
const COMPARE = [
  ['guess_average_mse', 'Always predict the training average', 'base'],
  ['test_mse', 'This build', 'this'],
  ['paper_mse', 'Published Perceiver CPI', 'paper'],
]

function comparisonChart(models) {
  const rows = ['davis', 'kiba', 'metz'].filter(key =>
    COMPARE.every(([field]) => Number.isFinite(models?.[key]?.[field])))
  if (!rows.length) return ''
  const top = Math.max(...rows.flatMap(key => COMPARE.map(([f]) => models[key][f]))) * 1.18
  const bars = rows.map(key => `<div class="bw-cmprow">
    <h4>${DATASETS[key].name}</h4>
    ${COMPARE.map(([field, label, cls]) => `<div class="bw-cmpbar">
      <span class="bw-cmplabel">${label}</span>
      <span class="bw-cmptrack"><i class="bw-cmp-${cls}"
        style="width:${(models[key][field] / top) * 100}%"></i></span>
      <b>${models[key][field].toFixed(3)}</b></div>`).join('')}
  </div>`).join('')
  const ci = rows.map(key => `<div class="bw-cirow">
    <span class="bw-cmplabel">${DATASETS[key].name}</span>
    <span class="bw-citrack">
      <i class="bw-cmp-this" style="width:${models[key].test_ci * 100}%"></i>
      <u style="left:${models[key].paper_ci * 100}%"></u>
    </span>
    <b>${models[key].test_ci.toFixed(3)}</b></div>`).join('')
  return `<div class="bw-compare">
    <div>
      <h4 class="bw-cmphead">Test MSE against two reference points <span>lower is better</span></h4>
      ${bars}
    </div>
    <div>
      <h4 class="bw-cmphead">Test CI <span>higher is better</span></h4>
      <div class="bw-ci">${ci}</div>
      <p class="bw-dim">The tick on each bar marks the published Perceiver CPI concordance
       index for that dataset. 0.5 is the ordering a coin would achieve.</p>
    </div>
  </div>`
}

export const about = () => `<article class="bw" id="about-top">

<section class="world-hero bw-entrance">
  <p class="bw-kicker">About</p>
  <h1 class="bw-title"><span>BINDSIGHT</span><span>WORLD</span></h1>
  <p class="bw-tagline">From molecular features to structural insight.</p>
  <p class="bw-lede">BindSight brings affinity prediction and structural inspection into one
   workspace. Its Perceiver CPI models estimate interaction strength from a compound and protein
   sequence, while a complementary structural engine helps inspect candidate binding poses and
   their molecular contacts.</p>
  <p class="bw-hint" aria-hidden="true">Drag to turn the world</p>
  <a class="pill-link" href="#how-to">Read the guide</a>
</section>

<div class="bw-reading">
<nav class="bw-nav" aria-label="About page sections">
  <a href="#how-to">How to use BindSight</a><a href="#datasets">Choosing a dataset</a>
  <a href="#metrics">Results</a><a href="#evidence">Evidence</a><a href="#sources">Sources</a>
</nav>
<div class="guide-chapters">

<section id="how-to" class="bw-sec" tabindex="-1">
  <h2>How to use BindSight</h2>
  <p class="bw-intro">Four steps. The two engines answer different questions about the same
   pair, and they run as related services rather than one feeding the other.</p>
  <ol class="bw-steps">${STEPS.map(([title, copy, art], i) => `<li class="bw-step">
    <svg viewBox="0 0 36 36" class="bw-glyph" aria-hidden="true">${art}</svg>
    <span class="bw-n">${i + 1}</span><h3>${title}</h3><p>${copy}</p></li>`).join('')}</ol>
</section>

<section id="datasets" class="bw-sec" tabindex="-1">
  <h2>Choosing a dataset</h2>
  <p class="bw-intro">Each model is trained on one dataset and answers on that dataset’s own
   scale. A 7 on Davis and a 7 on KIBA do not mean the same thing.</p>
  <div class="bw-folders" role="tablist" aria-label="Dataset">
    ${Object.entries(DATASETS).map(([key, d], i) => `<button class="bw-folder" role="tab"
      id="tab-${key}" data-dataset-tab="${key}" aria-controls="panel-datasets"
      aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">
      <svg viewBox="0 0 120 56" class="bw-thumb" aria-hidden="true">
        <path class="bw-tl" d="M4 44c14-4 20-26 34-26s20 22 34 22 20-18 34-22"/>
        <circle class="bw-td" cx="${[38, 60, 82][i]}" cy="${[22, 34, 26][i]}" r="5"/>
      </svg>
      <strong>${d.name}</strong><span>${d.unit}</span><em>${d.task}</em></button>`).join('')}
  </div>
  <div class="bw-panel" id="panel-datasets" role="tabpanel" aria-labelledby="tab-davis"
    tabindex="0">${datasetPanel('davis')}</div>
  <p class="bw-note">K<sub>d</sub> describes equilibrium dissociation, while K<sub>i</sub>
   describes inhibition affinity under the relevant assay model. IC<sub>50</sub> is the
   concentration producing half-maximal inhibition under specified assay conditions. These
   measures are related but are not interchangeable.</p>
</section>

<section id="metrics" class="bw-sec" tabindex="-1">
  <h2>How prediction quality is measured</h2>
  <p class="bw-intro">Three measures, all computed on pairs held out of training.</p>
  <div class="bw-tiles">
    <div class="bw-tile"><strong>${term('MSE')} <span>↓</span></strong>
      <p>Average squared prediction error. Lower is better within the same dataset and
       evaluation protocol.</p></div>
    <div class="bw-tile"><strong>RMSE <span>↓</span></strong>
      <p>The square root of MSE, expressed on the model’s label scale.</p></div>
    <div class="bw-tile"><strong>${term('CI')} <span>↑</span></strong>
      <p>Concordance index: agreement between predicted and observed pair ordering. Higher is
       better. It is not classification accuracy.</p></div>
  </div>
  <table id="model-table">
    <caption>Recorded single-fold results from the supplied paper, Table II. Dataset scales
     differ; errors should be compared within the same task.</caption>
    <thead><tr><th scope="col">Dataset</th><th scope="col">Test MSE</th>
      <th scope="col">Test RMSE</th><th scope="col">Test CI</th></tr></thead>
    <tbody>${RESULTS.map(([name, ...cells]) => `<tr><th scope="row">${name}</th>`
      + cells.map(c => `<td>${c}</td>`).join('') + '</tr>').join('')}</tbody>
  </table>
  <h3 class="bw-sub">Where these numbers sit</h3>
  <p>An error of 0.72 means nothing on its own. Each dataset is therefore shown against two
   references on its own scale: the error of answering every pair with the training mean, which
   is the floor a model has to beat to be learning anything, and the error published for
   Perceiver CPI on the same dataset.</p>
  <div id="bw-compare" role="status">
    <p class="bw-dim">Reading the reference figures from this backend…</p>
  </div>
  <p id="accuracy-status" class="bw-dim" role="status"></p>
  <h3 class="bw-sub">How the checkpoint was chosen</h3>
  <p>150 configured epochs, batch size 50, seed 0, and 4,672,073 parameters per serialized
   model. Validation ran each epoch, and the checkpoint with the lowest validation MSE was the
   one loaded for test evaluation.</p>
  ${checkpointPlot()}
  <p class="bw-dim">Only the first recorded validation value and the selected minimum are given
   in the paper’s text, so only those two are shown and no curve is drawn between them. Epoch
   indices follow the zero-based logs. The full curves are Figure 4 of
   <a href="${PAPER}#page=5">the paper</a>.</p>
  <details class="bw-aside"><summary>Supplementary five-fold summaries</summary>
    <p>Separate measurements, transcribed by the paper from the project report it cites. They
     are not the single-fold results above, and no five-fold KIBA summary is reported there.</p>
    <table class="bw-mini"><thead><tr><th scope="col">Dataset</th>
      <th scope="col">MSE (mean ± SD)</th><th scope="col">CI (mean ± SD)</th></tr></thead>
      <tbody>${FIVE_FOLD.map(([n, m, c]) => `<tr><th scope="row">${n}</th><td>${m}</td><td>${c}</td></tr>`).join('')}
      </tbody></table></details>
</section>

<section id="evidence" class="bw-sec" tabindex="-1">
  <h2>What the evidence does and does not show</h2>
  <p>An affinity estimate and a docked pose are different kinds of evidence about the same pair.
   The estimate is a regression on a dataset’s own scale; the pose is a geometric
   hypothesis with its own score. Neither confirms the other, and neither is a measurement.</p>
  <p>The primary results above are single-fold. The paper does not establish an affinity gain
   over the published Perceiver CPI results: on Davis, KIBA and Metz its measured MSE sits
   +0.2531, +0.0527 and +0.1040 above the published means.</p>
  <h3 class="bw-sub">How often a real structure was found</h3>
  <p class="bw-intro">How the structure lookup resolved over the Davis novel-pair test
   queries, as recorded in the project report.</p>
  <div class="bw-res">${RESOLUTION.map(([label, pct, cls]) => `<div class="bw-resrow">
    <span class="bw-reslabel">${label}</span>
    <span class="bw-resbar"><i class="bw-${cls}" style="width:${pct}%"></i></span>
    <b>${pct}%</b></div>`).join('')}</div>
  <p class="bw-dim">Only the first category supplies the queried complex. The other matches give
   useful context — the right receptor, or the right compound — but a related
   structure is not the pair you asked about, and 74% combined lookup coverage is not a 74%
   exact-complex rate.</p>
</section>

<section id="sources" class="bw-sec" tabindex="-1">
  <h2>Explore the pair. Understand the evidence.</h2>
  <div class="bw-end">
    <a class="pill-link" href="/project" data-route>Explore Project</a>
    <a class="bw-ghost" href="${PAPER}" target="_blank" rel="noopener">Read the research paper</a>
  </div>
  <p class="bw-cite">Every figure on this page is quoted from &ldquo;PerceiverCPI with a
   Dual-Engine Architecture for Binding Affinity Prediction and Structural Inspection&rdquo;,
   beside the table it comes from.</p>
  <div class="bw-sources">
    <a href="https://doi.org/10.1093/bioinformatics/btac731"><span>Perceiver CPI<small>Nguyen
      et al., Bioinformatics 2023 — the affinity architecture and the published
      results compared above</small></span><span aria-hidden="true">↗</span></a>
    <a href="https://vina.scripps.edu/"><span>AutoDock Vina<small>Pose search and docking
      score in the structural engine</small></span><span aria-hidden="true">↗</span></a>
  </div>
</section>

</div></div></article>`

/* -------------------------------------------------------------------- mount ---- */

export function mountAbout() {
  const controller = new AbortController()
  const signal = controller.signal
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const el = id => document.getElementById(id)

  // Reveal on entry. An observer rather than a scroll handler, so nothing runs per frame, and
  // reduced motion simply gets everything visible from the start.
  const revealing = document.querySelectorAll('.bw-sec, .bw-step, .bw-folder, .bw-tile')
  let observer = null
  if (reduced.matches) revealing.forEach(node => node.classList.add('bw-in'))
  else {
    observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        entry.target.classList.add('bw-in')
        observer.unobserve(entry.target)
      }
    }, {rootMargin: '0px 0px -8% 0px'})
    revealing.forEach(node => observer.observe(node))
    // An instant jump to #metrics or #sources can carry a card clean over the viewport without
    // the observer ever seeing it intersect, which would leave it invisible for good. After any
    // such jump, anything at or above the fold is simply declared arrived.
    const sweep = () => {
      for (const node of revealing) if (node.getBoundingClientRect().top < innerHeight) {
        node.classList.add('bw-in')
        observer.unobserve(node)
      }
    }
    addEventListener('hashchange', sweep, {signal})
    requestAnimationFrame(sweep)
  }

  // --- dataset folders -----------------------------------------------------------
  const tabs = [...document.querySelectorAll('[data-dataset-tab]')]
  function select(key, focus) {
    for (const tab of tabs) {
      const on = tab.dataset.datasetTab === key
      tab.setAttribute('aria-selected', String(on))
      tab.tabIndex = on ? 0 : -1
      if (on && focus) tab.focus()
    }
    const panel = el('panel-datasets')
    panel.innerHTML = datasetPanel(key)
    panel.setAttribute('aria-labelledby', 'tab-' + key)
  }
  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener('click', () => select(tab.dataset.datasetTab), {signal})
    tab.addEventListener('keydown', event => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
      if (!step) return
      event.preventDefault()
      select(tabs[(index + step + tabs.length) % tabs.length].dataset.datasetTab, true)
    }, {signal})
  }

  // --- the comparison chart, from the backend's own registry -----------------------
  // The table above is the paper's. The chart is the running system, so a reader can see that
  // the page and the backend have not drifted apart, and so the reference figures cannot be
  // quietly flattering: they are whatever this server reports.
  ;(async () => {
    const chart = el('bw-compare'), status = el('accuracy-status')
    try {
      const response = await fetch('/api/models', {signal, cache: 'no-store'})
      if (!response.ok) throw Error('unavailable')
      const {models} = await response.json()
      const markup = comparisonChart(models)
      if (!markup) throw Error('unavailable')
      chart.innerHTML = markup
      const served = ['davis', 'kiba', 'metz'].filter(name => Number.isFinite(models?.[name]?.test_mse))
      const beaten = served.filter(name => models[name].test_mse < models[name].guess_average_mse)
      status.textContent = `Read from this backend's model registry, covering the `
        + `${served.length} checkpoint${served.length === 1 ? '' : 's'} the table describes. `
        + (beaten.length === served.length
          ? 'Each scores below the always-predict-the-training-average baseline for its dataset.'
          : beaten.length
            ? `On ${served.filter(n => !beaten.includes(n)).map(n => DATASETS[n].name).join(' and ')}`
              + ' that baseline has the lower error, so the learned model is not an improvement there.'
            : 'None beats the always-predict-the-training-average baseline for its dataset.')
    } catch (error) {
      if (error.name === 'AbortError') return
      chart.innerHTML = ''
      status.textContent = 'The backend could not supply the reference figures for this chart.'
    }
  })()

  return () => {
    controller.abort()
    observer?.disconnect()
  }
}
