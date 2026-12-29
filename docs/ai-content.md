# Content for AI Agents and RAG

JSDA modules can produce any text, so the same pipeline that builds pages can prepare content for language models. JSDA-Kit has no AI dependency at runtime: the output is ordinary text and web code that people, agents, browsers and other tools can inspect.

## HTML as an Interface for Models

HTML is a compact, structured description of content, relationships, state and actions:

```html
<product-card name="Mechanical Keyboard" price="129.00" availability="in-stock">
  <h2 bind="textContent: @name">Mechanical Keyboard</h2>
  <data bind="textContent: @price">129.00</data>
  <button bind="onclick: addToCart">Add to cart</button>
</product-card>
```

The markup tells a model what the object is, which facts belong to it and which action is available.

- **Domain vocabulary in the DOM**: names such as `<login-widget>`, `<product-card>` and `<account-summary>` keep the concepts of the application instead of hiding them behind generic elements and generated classes.
- **Structured context without client execution**: SSG and SSR put the content into HTML, so agents, crawlers and retrieval systems can read it at once.
- **DOM as an agent interface**: elements and attributes describe the page and the interactions available through links, buttons, inputs and forms.
- **Less context, less guesswork**: compact ES modules, explicit bindings and predictable conventions reduce the code that an agent has to reconstruct before it can work on a feature.
- **One representation, controlled by people**: the context available to an agent is also visible in the source, page output, tests, diffs and browser developer tools.

## Markdown and Other Text Formats

Markdown is a common format for the input and output of language models. A JSDA module can build an `.md` file with full JavaScript:

```js
// src/static/knowledge/index.md.js
let project = 'Example Project';
let modules = [
  {
    name: 'auth',
    summary: 'Authentication and session handling',
  },
  {
    name: 'catalog',
    summary: 'Product discovery and metadata',
  },
];

export default () => `
# ${project}

${modules.map((module) => `- ${module.name}: ${module.summary}`).join('\n')}
`;
```

The build writes it to `dist/knowledge/index.md`. Documentation, prompts, reports, manifests and `llms.txt` files are made in the same way. Add their names to `static.entryPatterns` when they do not start with `index`, see [SSG](./ssg.md#file-naming-convention).

## RAG Pipelines

JSDA-Kit does not include a vector database or an embedding engine. It is the generation layer around them, and it does not force one storage or retrieval model:

- Generate stable Markdown documents, split into chunks, with headings, source identifiers and front matter.
- Produce JSON or JSONL records with content, metadata, relationships, permissions and citation targets.
- Build context packs for a domain, indexes, manifests, `llms.txt` files and readable copies of model input.
- Create static snapshots of knowledge at build time, or dynamic context endpoints at request time.
- Connect existing parsers, embedding services, vector stores, search systems or rerankers through ordinary imports and functions.

```txt
Source data > JSDA modules > Markdown, JSONL, HTML > index or retriever > LLM
```

The inputs of a RAG system become reproducible and testable, and people can read them.
