import { readFile, writeFile } from 'node:fs/promises'
import { createEmailManager } from '@winai/mde-email'

const receipt = await readFile(new URL('./receipt.md', import.meta.url), 'utf8')
const emails = createEmailManager({
  templates: { receipt },
  partials: { footer: 'Contact [customer support](mailto:help@example.com).' },
})
const result = await emails.render('receipt', {
  customer: { name: 'Alex' },
  order: {
    id: 'A-123',
    paid: false,
    link: 'https://example.com/pay?id=123&lang=en',
    items: [
      { name: 'Green tea', quantity: 2, price: 80 },
      { name: 'Coffee', quantity: 1, price: 60 },
    ],
    total: 220,
  },
})
console.log(result.subject, result.diagnostics, result.text)
for (const format of ['html', 'mjml', 'text']) {
  await writeFile('preview.' + format, result[format])
}
