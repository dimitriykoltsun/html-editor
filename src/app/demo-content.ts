const BUDGET = [
  ['Item', 'Quantity', 'Price', 'Total'],
  ['Raised beds', '24', '€45', '€1,080'],
  ['Tool shed', '1', '€1,350', '€1,350'],
  ['Rain barrels', '4', '€80', '€320'],
  ['Soil, m³', '12', '€38', '€456'],
];

const budgetRows = BUDGET.map(
  (row) =>
    `<tr>${row
      .map((text) => `<td><div class="table-cell"><div contenteditable="true">${text}</div></div></td>`)
      .join('')}</tr>`
).join('');

const field = (id: string, key: string, name: string) =>
  `<span id="${id}" class="html-editor--chips-wrap" template-var="${key}" contenteditable="false">` +
  `<span class="html-editor--chips" style="font-size: 14px;">${name}</span></span>`;

const headerFooter = (type: 'header' | 'footer', content: string) => `
<div class="html-editor--${type}-block pos-r${type === 'footer' ? ' p-d-flex' : ''}" type="${type}" id="html-editor--${type}-block">
  <div id="html-editor--${type}-block-column-1" class="layout-col" style="width:100%; padding:0; height:fit-content" contenteditable="false">
    <div contenteditable="true" class="html-editor--content" style="text-align: center;">${content}&nbsp;</div>
  </div>
  <div class="${type === 'header' ? 'marker-b' : 'marker-t'} ${type}-marker" contenteditable="false"></div>
</div>`;

const column = (index: 1 | 2, text: string) => `
  <div id="row-demo-column-${index}" class="layout-col html-editor--col-6${index === 2 ? ' m-l-20' : ''}" contenteditable="false">
    <div class="${index === 1 ? 'marker-r' : 'marker-l'} row-marker"></div>
    <div contenteditable="true" class="html-editor--content"><div class="html-editor--inside-container">${text}</div></div>
  </div>`;

/** Стартовый документ: разметка та же, что редактор сам отдаёт в модель. */
export const DEMO_CONTENT = `
${headerFooter('header', `Community Garden Plan, updated&nbsp;${field('field-demo-date', 'f__time', 'Date and time')}`)}
<h1>Community Garden Plan</h1>
<p><i>This is a sample document. Click anywhere to change it, then export it to PDF or Word.</i></p>
<p>The garden on Linden Street opens in <b>April</b> with 24 plots, a tool shed and a rainwater system. This plan covers the first season: who does what, what it costs and how we decide what to plant.</p>
<h2>Goals for the first season</h2>
<ul><li>Give every plot to a family before the opening day</li><li>Collect at least half of the water we use from the roof</li><li>Hold one open workshop a month, free for neighbours</li></ul>
<h2>Budget</h2>
<p>Prices include delivery. The shed is the only item that needs a contractor.</p>
<p><br></p>
<div class="table-container" contenteditable="false" id="table-container-demo" style="position: relative;"><table id="table_resize_demo" contenteditable="false" class="table header-row"><tbody>${budgetRows}</tbody></table></div>
<h2>How plots are shared</h2>
<div class="html-editor--row pos-r" id="row-demo" type="1:1">${column(1, 'Each family looks after one plot and one shared bed. Paths and the compost corner are everyone’s job.')}${column(2, 'Plots are given by draw in March. If a plot stays empty for a month, it goes to the next family on the list.')}
</div>
<h2>Planting calendar</h2>
<p>We start with crops that forgive mistakes. Peas, radishes and spinach go into the ground as soon as the soil can be worked, and they are ready before the summer heat. Tomatoes and peppers wait indoors until the nights stay above ten degrees.</p>
<p>In June the first beds become free. We fill them with beans and courgettes, which need little care while people are on holiday. A shared watering list hangs on the shed door, and each family signs up for two evenings a month.</p>
<p>Autumn is for garlic, broad beans and repairs. Before the first frost we empty the barrels, clean the tools and cover the beds with leaves.</p>
<h2>Watering and tools</h2>
<p>The barrels hold two thousand litres, enough for about ten dry days. When they run low, the tap by the gate opens for one hour in the evening. Tools stay in the shed and go back clean, so the next person can start right away.</p>
<h2>Decisions</h2>
<p>We meet on the first Sunday of the month. Anyone with a plot can suggest a change, and we vote by a show of hands. Notes from every meeting are pinned to the board near the entrance.</p>
${headerFooter('footer', `Linden Street Garden, page&nbsp;${field('field-demo-page', 'f__page', 'Page number')}`)}
`;
