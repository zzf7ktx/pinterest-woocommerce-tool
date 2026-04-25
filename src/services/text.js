function stripHtml(input) {
  return (input || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateText(input, maxLength) {
  if (!input) {
    return '';
  }

  if (input.length <= maxLength) {
    return input;
  }

  return `${input.slice(0, maxLength - 1).trim()}…`;
}

module.exports = {
  stripHtml,
  truncateText,
};
