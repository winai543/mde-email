import Handlebars from 'handlebars'
import { parse } from 'yaml'
import { convert } from 'html-to-text'
import { createEngine } from '@winai/mde'
import { mjmlRenderer } from '@winai/mde/renderers/mjml'

function literal(value) {
  // Markdown resolves numeric entities after parsing block and inline syntax.
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[!-/:-@\[-`{-~]|^ +| +$/g, (char) =>
      char.startsWith(' ')
        ? '&#32;'.repeat(char.length)
        : `&#${char.charCodeAt(0)};`,
    )
}

function url(value) {
  const parsed = new URL(value)
  if (!['https:', 'http:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
    throw new Error('Unsupported email URL protocol')
  }
  return parsed.href.replace(
    /["'()<>\x60]/g,
    (char) => '%' + char.charCodeAt(0).toString(16),
  )
}

function compile(hbs, source, markdown, strict) {
  const tree = hbs.parse(source)
  // Wrap output expressions only. Conditions and loops need the original values.
  function visit(program) {
    for (const node of program.body) {
      if (node.type === 'MustacheStatement') {
        if (!node.escaped) throw new Error('Raw bindings are disabled')
        if (node.params.length || node.hash) {
          if (
            node.path.original !== 'url' ||
            node.params.length !== 1 ||
            node.hash
          )
            throw new Error('Only {{url path}} accepts arguments')
        } else if (markdown) {
          node.path.strict = true
          node.params = [node.path]
          node.path = hbs.parse('{{mdeLiteral}}').body[0].path
        }
      }
      if (node.program) visit(node.program)
      if (node.inverse) visit(node.inverse)
    }
  }
  visit(tree)
  return hbs.compile(tree, { noEscape: true, strict })
}

function splitTemplate(source) {
  const opening = /^\uFEFF?---[ \t]*\r?\n/.exec(source)
  if (!opening)
    throw new Error('Expected YAML front matter with an email subject')
  const remainder = source.slice(opening[0].length)
  const closing = /^---[ \t]*(?:\r?\n|$)/m.exec(remainder)
  if (!closing) throw new Error('Unclosed YAML front matter')
  const metadata = parse(remainder.slice(0, closing.index))
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata))
    throw new Error('Expected a YAML mapping for email front matter')
  return [metadata, remainder.slice(closing.index + closing[0].length)]
}

function validateEnvelope(envelope) {
  const message = { ...envelope }
  for (const field of ['to', 'from', 'replyTo', 'cc', 'bcc']) {
    const value = message[field]
    if (field !== 'to' && value === undefined) continue
    const list = Array.isArray(value) && ['to', 'cc', 'bcc'].includes(field)
    const addresses = list ? [...value] : [value]
    if (
      field === 'to' &&
      (!addresses.length ||
        value == null ||
        addresses.every(
          (address) => typeof address === 'string' && !address.trim(),
        ))
    ) {
      throw new Error('Missing recipient')
    }
    if (
      addresses.some(
        (address) =>
          typeof address !== 'string' ||
          /[\r\n\0]/.test(address) ||
          !address.trim(),
      )
    )
      throw new Error(`Invalid email envelope field: ${field}`)
    if (list) message[field] = addresses
  }
  return message
}

export function createEmailManager({
  templates = {},
  partials = {},
  strict = true,
  assetBase,
  theme,
  transport,
  failOnDiagnostics = false,
} = {}) {
  const engine = createEngine().use(mjmlRenderer)
  const hbs = Handlebars.create()
  hbs.registerHelper('mdeLiteral', literal)
  hbs.registerHelper('url', url)
  const registry = new Map()

  function registerPartial(name, source) {
    hbs.registerPartial(name, compile(hbs, source, true, strict))
  }

  function register(name, source) {
    const [meta, body] = splitTemplate(source)
    const subject = String(meta.subject ?? meta.title ?? '')
    if (!subject.trim())
      throw new Error('Set subject or title in email front matter')
    registry.set(name, {
      subject: compile(hbs, subject, false, strict),
      preview: compile(hbs, String(meta.preview ?? ''), false, strict),
      body: compile(hbs, body, true, strict),
      assetBase: meta.assetBase ?? assetBase,
      webUrl: meta.webUrl,
    })
  }

  for (const entry of Object.entries(partials)) registerPartial(...entry)
  for (const entry of Object.entries(templates)) register(...entry)

  async function render(name, data = {}) {
    const template = registry.get(name)
    if (!template) throw new Error(`Unknown email template: ${name}`)
    const rawSubject = template.subject(data)
    if (!rawSubject.trim() || /[\r\n\0]/.test(rawSubject))
      throw new Error('Expected a non-empty single-line subject')
    const subject = rawSubject.trim()
    const preview = template.preview(data)
    const markdown = template.body(data)
    const { html, mjml, diagnostics } = await engine.renderTo(markdown, {
      renderer: 'mjml',
      title: subject,
      preview,
      theme,
      assetBase: template.assetBase,
      webUrl: template.webUrl,
    })
    const text = convert(html, {
      wordwrap: false,
      selectors: [
        { selector: 'div[style*="display:none"]', format: 'skip' },
        { selector: 'a', options: { hideLinkHrefIfSameAsText: true } },
        ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((selector) => ({
          selector,
          options: { uppercase: false },
        })),
      ],
    })
    return { subject, preview, markdown, html, mjml, text, diagnostics }
  }

  async function send(name, data, envelope) {
    if (!transport) throw new Error('Configure a transport before sending')
    const message = validateEnvelope(envelope)
    const { subject, html, text, diagnostics } = await render(name, data)
    if (failOnDiagnostics && diagnostics.length) {
      const issues = diagnostics.map(
        ({ line, message }) => `line ${line}: ${message}`,
      )
      throw new Error(
        `Email rendering reported diagnostics for "${name}": ${issues.join(', ')}`,
      )
    }
    return transport({ ...message, subject, html, text })
  }

  return {
    register,
    registerPartial,
    render,
    send,
    list: () => [...registry.keys()],
    remove: (name) => registry.delete(name),
  }
}

export async function renderEmail(source, data, options) {
  return createEmailManager({
    ...options,
    templates: { email: source },
  }).render('email', data)
}

export async function loadTemplates(directory) {
  const { readdir, readFile } = await import('node:fs/promises')
  const { join, basename } = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  const root = directory instanceof URL ? fileURLToPath(directory) : directory
  const files = (await readdir(root, { withFileTypes: true }))
    .filter((file) => file.isFile() && file.name.endsWith('.md'))
    .map((file) => file.name)
    .sort()
  return Object.fromEntries(
    await Promise.all(
      files.map(async (file) => [
        basename(file, '.md'),
        await readFile(join(root, file), 'utf8'),
      ]),
    ),
  )
}
