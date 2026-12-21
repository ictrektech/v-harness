(() => {
  const button = document.createElement('button');
  button.id = 'mini-draw';
  button.textContent = 'Draw';
  document.querySelector('.controls').prepend(button);
  const svg = document.getElementById('inkSvg');
  let active = false, path;
  button.onclick = () => {
    active = !active;
    button.textContent = active ? 'Done' : 'Draw';
    svg.style.pointerEvents = active ? 'auto' : 'none';
    svg.style.cursor = active ? 'crosshair' : '';
  };
  function point(event) {
    const rect = svg.getBoundingClientRect();
    return [(event.clientX - rect.left) * 1000 / rect.width, (event.clientY - rect.top) * 1000 / rect.height].join(',');
  }
  svg.onpointerdown = event => {
    if (!active) return;
    svg.setPointerCapture(event.pointerId);
    path = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    path.setAttribute('stroke', '#ff685c');
    path.setAttribute('stroke-width', '4');
    path.setAttribute('fill', 'none');
    path.setAttribute('points', point(event));
    svg.append(path);
  };
  svg.onpointermove = event => {
    if (path && svg.hasPointerCapture(event.pointerId)) path.setAttribute('points', path.getAttribute('points') + ' ' + point(event));
  };
  svg.onlostpointercapture = () => { path = undefined; };
})();
