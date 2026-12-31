import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createEmailManager, renderEmail } from '@winai/mde-email'

const source = (body) => '---\nsubject: Hi\n---\n' + body
const receipt = await readFile(
  new URL('../examples/receipt.md', import.meta.url),
  'utf8',
)

test('receipt includes subject, preview, list, link and reusable partial', async () => {
  const result = await renderEmail(
    receipt,
    {
      customer: { name: 'Alex & Ben' },
      order: {
        id: '42',
        total: 50,
        paid: false,
        items: [{ name: 'Tea', quantity: 2, price: 25 }],
        link: 'https://example.com/?x=1&y=2',
      },
    },
    { partials: { footer: 'Thank you' } },
  )
  assert.equal(result.subject, 'Order 42 for Alex & Ben')
  assert.equal(result.preview, 'Order total 50 THB')
  assert.match(
    result.mjml,
    /<mj-button href="https:\/\/example.com\/\?x=1&amp;y=2"/,
  )
  assert.match(result.html, /<strong>Tea<\/strong>/)
  assert.match(result.text, /Tea × 2/)
  assert.match(result.text, /Thank you/)
  assert.doesNotMatch(result.text, /Order total/)
  assert.deepEqual(result.diagnostics, [])
})

test('nested loops, parent context, index, empty list and conditions', async () => {
  const result = await renderEmail(
    source(
      '{{#each groups}}{{#each rows}}{{../name}}-{{@index}}={{this}} {{else}}empty{{/each}}{{/each}} {{#if paid}}paid{{else}}unpaid{{/if}}',
    ),
    {
      groups: [
        { name: 'A', rows: [0, 2] },
        { name: 'B', rows: [] },
      ],
      paid: false,
    },
  )
  assert.equal(result.text, 'A-0=0 A-1=2 empty unpaid')
})

test('untrusted text stays literal', async () => {
  const name = '**SALE** <img src=x> [click](https://example.org) & "A"'
  const result = await renderEmail(source('{{name}}'), { name })
  assert.equal(result.text, name)
  assert.doesNotMatch(result.html, /<img |<strong>|<a href=/)
  await assert.rejects(
    renderEmail(source('{{url link}}'), { link: 'javascript:alert(1)' }),
    /protocol/,
  )
  await assert.rejects(
    renderEmail('---\nsubject: "{{name}}"\n---\nok', { name: 'Hi\r\nBcc: x' }),
    /single-line/,
  )
  await assert.rejects(renderEmail(source('{{{name}}}'), { name }), /Raw/)
})

test('missing keys, lenient mode and MDE warnings', async () => {
  await assert.rejects(renderEmail(source('{{name}}')), /name/)
  assert.equal(
    (await renderEmail(source('Welcome {{name}}'), {}, { strict: false })).text,
    'Welcome',
  )
  assert.ok(
    (await renderEmail(source('[Help](/help)'))).diagnostics.some(
      (d) => d.code === 'email-url',
    ),
  )
})

test('registry updates, concurrent renders and delivery through injected transport', async () => {
  const sent = []
  const manager = createEmailManager({ transport: (msg) => sent.push(msg) })
  manager.register('hi', source('{{name}} {{> footer}}'))
  manager.registerPartial('footer', 'here')
  assert.deepEqual(manager.list(), ['hi'])
  const replies = await Promise.all(
    ['Amy', 'Ben'].map((name) => manager.render('hi', { name })),
  )
  assert.deepEqual(
    replies.map((x) => x.text),
    ['Amy here', 'Ben here'],
  )
  manager.registerPartial('footer', 'there')
  await assert.rejects(manager.send('hi', {}, { to: 'a@example.org' }), /name/)
  assert.equal(
    await manager.send('hi', { name: 'A' }, { to: 'a@example.org' }),
    1,
  )
  assert.equal(sent[0].text, 'A there')
  assert.equal(sent[0].subject, 'Hi')
  manager.register('hi', source('Updated'))
  assert.equal((await manager.render('hi')).text, 'Updated')
  assert.ok(manager.remove('hi'))
  await assert.rejects(manager.render('hi'), /Unknown/)
})

test('load only Markdown files by basename', async () => {
  const { loadTemplates } = await import('@winai/mde-email')
  assert.deepEqual(
    await loadTemplates(new URL('../examples/', import.meta.url)),
    { receipt },
  )
})

test('delivery errors propagate and never send without a recipient', async () => {
  const manager = createEmailManager({
    templates: { hello: source('Hi') },
    transport: async () => {
      throw new Error('Provider failed')
    },
  })
  await assert.rejects(manager.send('hello', {}, {}), /recipient/)
  await assert.rejects(
    manager.send('hello', {}, { to: 'a@example.org' }),
    /Provider failed/,
  )
  await assert.rejects(createEmailManager().send('hello', {}, {}), /transport/)
})

test('front matter accepts a UTF-8 BOM and CRLF and reports malformed templates', async () => {
  const email = await renderEmail(
    '\uFEFF---\r\ntitle: Example\r\n---\r\n## Next steps',
  )
  assert.equal(email.subject, 'Example')
  assert.equal(email.text, 'Next steps')
  await assert.rejects(renderEmail('No front matter'), /YAML front matter/)
  await assert.rejects(renderEmail('---\nsubject: Hi'), /Unclosed/)
  await assert.rejects(renderEmail('---\n- invalid\n---\nHi'), /YAML mapping/)
  await assert.rejects(
    renderEmail('---\npreview: Hi\n---\nHi'),
    /subject or title/,
  )
  await assert.rejects(
    renderEmail('---\nsubject: "{{name}}"\n---\nHi', { name: 'Hello\r\n' }),
    /single-line/,
  )
})

test('delivery rejects invalid headers and can block on rendering diagnostics', async () => {
  const delivered = []
  const manager = createEmailManager({
    templates: { warn: source('[Help](/help)'), clean: source('Hello') },
    transport: (message) => delivered.push(message),
    failOnDiagnostics: true,
  })
  await assert.rejects(
    manager.send('clean', {}, { to: [] }),
    /Missing recipient/,
  )
  await assert.rejects(
    manager.send('clean', {}, { to: '  ' }),
    /Missing recipient/,
  )
  await assert.rejects(
    manager.send(
      'clean',
      {},
      { to: 'a@example.com', replyTo: 'b@example.com\nCc: c' },
    ),
    /replyTo/,
  )
  await assert.rejects(
    manager.send('warn', {}, { to: 'a@example.com' }),
    /rendering reported diagnostics/,
  )
  assert.equal(delivered.length, 0)
  assert.equal(await manager.send('clean', {}, { to: ['a@example.com'] }), 1)
})
