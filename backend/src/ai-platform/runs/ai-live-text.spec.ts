import { answerPrefix } from './ai-live-text.js';
it('decodes only complete visible string fragments', () => {
  const body = JSON.stringify({
    status: 'answer',
    text: 'Order "A"\n📦',
    workspaceAction: { body: 'private' },
  });
  for (let i = 0; i < body.length; i++)
    expect('Order "A"\n📦'.startsWith(answerPrefix(body.slice(0, i)))).toBe(true);
  expect(answerPrefix(body)).toBe('Order "A"\n📦');
  expect(answerPrefix('{"status":"answer","text":"ok\\u004')).toBe('ok');
  expect(answerPrefix('{"arguments":{"text":"hidden"}}')).toBe('');
});
