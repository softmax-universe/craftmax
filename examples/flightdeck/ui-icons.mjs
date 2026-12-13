// Trusted, decorative SVGs shared by static controls and dynamic inspectors.
const paths = {
  copy: ['M9 9h10v11H9z','M6 16H3V3h11v3'],
  check: ['m5 12 4 4L19 6'],
  search: ['M21 21l-5-5','M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0'],
  error: ['m6 6 12 12','M18 6 6 18']
};
export const iconHTML = name => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name].map(d => `<path d="${d}"></path>`).join('')}</svg>`;
export const copyButtonHTML = id => `<button id="${id}" type="button" class="copy-json" aria-label="Copy JSON" title="Copy JSON">${iconHTML('copy')}</button>`;
export const iconsScript = `const iconPaths = ${JSON.stringify(paths)};` + String.raw`
  function setButtonIcon(button,name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    for (const [key,value] of Object.entries({viewBox:'0 0 24 24',width:'14',height:'14',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'})) svg.setAttribute(key,value);
    for (const d of iconPaths[name]) {
      const path = document.createElementNS('http://www.w3.org/2000/svg','path'); path.setAttribute('d',d); svg.append(path);
    }
    button.replaceChildren(svg);
  }
  function bindCopyJSON(button,getValue,status) {
    button.setAttribute('aria-label','Copy JSON'); button.setAttribute('title','Copy JSON');
    let reset;
    button.addEventListener('click',async () => {
      clearTimeout(reset);
      try {
        await navigator.clipboard.writeText(json(getValue()));
        button.dataset.copyState = 'success'; setButtonIcon(button,'check');
        button.setAttribute('title','Copied'); if (status) status.textContent = 'Copied';
      } catch (_) {
        button.dataset.copyState = 'error'; setButtonIcon(button,'error');
        button.setAttribute('title','Copy unavailable'); if (status) status.textContent = 'Copy unavailable';
      }
      reset = setTimeout(() => {
        button.dataset.copyState = ''; setButtonIcon(button,'copy'); button.setAttribute('title','Copy JSON');
        if (status) status.textContent = '';
      },1500);
    });
    return button;
  }
`;
