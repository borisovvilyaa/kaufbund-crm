import { answerPrefix } from './ai-live-text.js';
it('decodes only complete visible string fragments', () => {
  const body = JSON.stringify({
    status: 'answer',
    text: 'Hi\n"world"',
    workspaceAction: { body: 'private' },
  });
  for (let i = 0; i < body.length; i++)
    expect('Hi\n"world"'.startsWith(answerPrefix(body.slice(0, i)))).toBe(true);
  expect(answerPrefix(body)).toBe('Hi\n"world"');
  expect(answerPrefix('{"status":"answer","text":"ok\\u004')).toBe('ok');
  expect(answerPrefix('{"arguments":{"text":"hidden"}}')).toBe('');
});
