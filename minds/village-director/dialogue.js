// Reviewed, finite minor-safe village dialogue. Models choose, never author wire prose.
export const dialogue = Object.freeze({
  forge: 'The forge is warm today. How is the village doing?',
  bread: 'The bakery smells of fresh bread this morning.',
  books: 'A quiet afternoon is a good time for a book.',
  herbs: 'The garden herbs are growing well this season.',
  harvest: 'There is always something to tend in the garden.',
  square: 'It is good to meet everyone by the fountain.',
  agree: 'That sounds like a pleasant day in the village.',
  help: 'I noticed a helper nearby. The village is busy today.',
  build: 'There is building work nearby. The village keeps changing.',
  welcome: 'Welcome! We were just talking about village life.',
  goodbye: 'Until next time. I should get back to my daily rounds.',
});
export const replySchema = Object.freeze({
  type: 'object', additionalProperties: false, required: ['line'],
  properties: {line: {type: 'string', enum: Object.keys(dialogue)}},
});
export const isVillageLine = text => Object.values(dialogue).includes(text);
// Menu keys are Policy (host-reviewed). Player chat/sign/book/item-name text is
// Evidence (./evidence.js) and may select nothing here except via closed labels.
