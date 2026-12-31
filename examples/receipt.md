---
subject: 'Order {{order.id}} for {{customer.name}}'
preview: 'Order total {{order.total}} THB'
---
# Thank you, {{customer.name}}!

{{#each order.items}}
- **{{name}}** × {{quantity}} — {{price}} THB
{{else}}
There are no items in this order.
{{/each}}

**Total {{order.total}} THB**

{{#if order.paid}}
We received your payment.
{{else}}
::: button {title="Pay now" href="{{url order.link}}"}
:::
{{/if}}

{{> footer}}
