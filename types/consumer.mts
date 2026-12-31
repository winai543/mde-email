import {
  createEmailManager,
  loadTemplates,
  renderEmail,
} from '@winai/mde-email'
const emails = createEmailManager({
  templates: await loadTemplates('./examples'),
  transport: async (message) => ({ id: message.subject }),
})
const sent = await emails.send('receipt', {}, { to: 'demo@example.com' })
sent.id.toUpperCase()
const preview = await renderEmail('---\nsubject: Hi\n---\nHello')
preview.html.toUpperCase()
