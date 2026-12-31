# @winai/mde-email

Render reusable Markdown email templates in Node.js. Use Handlebars to bind recipient data, loop through lists, and include shared content. MDE and MJML generate email HTML, and the library also returns a plain-text version. [MDE source](https://github.com/winai543/mde)

[GitHub repository](https://github.com/winai543/mde-email) · [Report an issue](https://github.com/winai543/mde-email/issues)

## Install

This package uses ES modules. Node.js 24.15 or later is recommended because some dependencies emit engine warnings on Node.js 22.14.

```sh
npm install @winai/mde-email
```

## Render an email

```js
import { renderEmail } from '@winai/mde-email'

const result = await renderEmail(`---
subject: 'Hello {{customer.name}}'
preview: 'Your order summary'
---
# Your order

{{#each items}}
- {{name}} × {{qty}}
{{else}}
There are no items in this order.
{{/each}}

{{#if paid}}
We received your payment.
{{else}}
[View your order]({{url link}})
{{/if}}`, {
  customer: { name: 'Alex' },
  items: [{ name: 'Coffee', qty: 2 }],
  paid: false,
  link: 'https://example.com/orders/42',
})

console.log(result.subject, result.text, result.diagnostics)
```

The result contains `subject`, `preview`, `markdown` with the data applied, `mjml`, `html`, `text`, and MDE `diagnostics`. Review the diagnostics for issues such as invalid links or unsupported email components.

## Manage templates and send with Nodemailer

Install Nodemailer with `npm install nodemailer`. Copy the receipt template into an `emails` directory next to your script and set `SMTP_URL`, `MAIL_FROM`, and `MAIL_TO` in the environment. The call to `send` delivers the email via your configured SMTP service. [Receipt template](examples/receipt.md)

```js
import nodemailer from 'nodemailer'
import { createEmailManager, loadTemplates } from '@winai/mde-email'

const smtp = nodemailer.createTransport(process.env.SMTP_URL)
const emails = createEmailManager({
  templates: await loadTemplates(new URL('./emails/', import.meta.url)),
  partials: { footer: 'Contact [customer support](mailto:help@example.com).' },
  transport: message => smtp.sendMail(message),
  failOnDiagnostics: true,
  theme: 'ocean',
  assetBase: 'https://example.com/',
})

const data = {
  customer: { name: 'Alex' },
  order: {
    id: '42',
    paid: true,
    total: 120,
    items: [{ name: 'Coffee', quantity: 2, price: 60 }],
  },
}

const info = await emails.send('receipt', data, {
  from: process.env.MAIL_FROM,
  to: process.env.MAIL_TO,
})
console.log(info.messageId)
```

- `loadTemplates(directory)` loads `.md` files from one directory and uses each filename without its extension as the key. You can also use it to load partials from a separate directory.
- `register(name, source)` adds or replaces a template in memory. Use `list()` to get template names and `remove(name)` to delete one.
- `registerPartial(name, source)` adds or replaces shared content. Include it with Handlebars syntax such as `{{> footer}}`.
- `send(name, data, envelope)` passes the rendered subject, HTML, plain text, and envelope to the configured transport and returns its result. Set `failOnDiagnostics: true` to reject delivery when MDE reports diagnostics. By default, diagnostics are available from `render` and delivery proceeds.
- Choose `light`, `dark`, or `ocean` as the theme. Set static `assetBase` and `webUrl` values in YAML front matter.

## Bind template data

Set `subject` or `title` in YAML front matter. Quote values that contain template expressions and use `preview` for the inbox preview text.

Templates support nested paths such as `{{user.name}}`, loops with `{{#each items}}`, the current value with `{{this}}`, zero-based indices with `{{@index}}`, parent values such as `{{../name}}`, and conditions with `{{#if}}`, `{{else}}`, and `{{#unless}}`. A missing condition or collection follows the corresponding Handlebars block behavior. Rendering a missing value directly throws by default. Set `strict: false` to allow missing values.

Use trusted templates and partials, and pass JSON-like data. Text bindings are designed for ordinary Markdown text. They encode punctuation as numeric entities and replace line breaks with spaces. Code fences and MDE directive attributes can display those entities literally. Triple-brace expressions are disabled.

Use `{{url order.link}}` for a full URL in a Markdown link or button `href`. It accepts HTTP, HTTPS, mailto, and tel URLs. Validate link destinations and envelope fields in your application, and keep SMTP credentials outside templates.

## Develop and publish

```sh
npm ci
npm test
npm run check
npm run preview
npm pack --dry-run
npm publish --dry-run
```

`npm run preview` generates `preview.html`, `preview.mjml`, and `preview.text` in the current directory.

To publish, sign in with an account that can publish to the `@winai` scope. The package sets the npm registry and public access in `publishConfig`. Publishing runs the TypeScript check and test suite first. [npm guide to publishing scoped public packages](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages/)

```sh
npm login --registry=https://registry.npmjs.org/
npm publish
```

## License

[MIT](LICENSE)
