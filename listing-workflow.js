// Only these owner-supplied fields can be selected for public display.
window.MillionWorkflow = Object.freeze({
  fields: [
    ['town', 'Town or city'], ['barangay', 'Barangay'], ['area_sqm', 'Approximate area'],
    ['use_occupants', 'Current use and occupants'], ['road', 'Road access'],
    ['water', 'Water'], ['power', 'Power'], ['offers', 'Open to']
  ],
  format(key, value) {
    if (value === null || value === undefined || value === '') return 'Not provided';
    if (key === 'area_sqm') return `${Number(value).toLocaleString()} m²`;
    return Array.isArray(value) ? value.join(', ') : String(value);
  },
  element(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
});
