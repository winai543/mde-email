export interface RenderedEmail {
  subject: string
  preview: string
  markdown: string
  mjml: string
  html: string
  text: string
  diagnostics: Array<{
    line: number
    directive: string
    code: string
    message: string
  }>
}

export interface Envelope {
  to: string | string[]
  from?: string
  replyTo?: string
  cc?: string | string[]
  bcc?: string | string[]
}
export type Message = Envelope &
  Pick<RenderedEmail, 'subject' | 'html' | 'text'>
export interface RenderOptions {
  partials?: Record<string, string>
  assetBase?: string | URL
  theme?: 'light' | 'dark' | 'ocean'
  strict?: boolean
}
export interface ManagerOptions<T> extends RenderOptions {
  templates?: Record<string, string>
  transport?: (message: Message) => T | Promise<T>
  failOnDiagnostics?: boolean
}
export interface EmailManager<T> {
  register(name: string, source: string): void
  registerPartial(name: string, source: string): void
  list(): string[]
  remove(name: string): boolean
  render(name: string, data?: object): Promise<RenderedEmail>
  send(name: string, data: object, envelope: Envelope): Promise<Awaited<T>>
}
export function createEmailManager<T = unknown>(
  options?: ManagerOptions<T>,
): EmailManager<T>
export function renderEmail(
  source: string,
  data?: object,
  options?: RenderOptions,
): Promise<RenderedEmail>
export function loadTemplates(
  directory: string | URL,
): Promise<Record<string, string>>
