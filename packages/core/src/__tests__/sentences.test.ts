import { describe, expect, it } from 'vitest'
import {
  extractSentences,
  getSentence,
  hashSentenceText,
  parseArticleBlocks,
} from '../index.js'

describe('@ireport/core — sentences.ts', () => {
  it('parses headings, paragraphs, blockquotes, lists, and codeblocks with global 0-based sentence indices', () => {
    const md = [
      '# 欢迎来到 #Sudo',
      '',
      '第一句话。第二句话！',
      '',
      '```ts',
      'const a = "Hello. World! 这不是句子。";',
      'console.log(a);',
      '```',
      '',
      '> 引用一句名言。保持独立思考！',
      '',
      '- 列表第一项。补充一句。',
      '- 列表第二项',
      '',
      '1. 有序一项。',
      '2. 有序二项？',
    ].join('\n')

    const blocks = parseArticleBlocks(md)
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'codeblock',
      'paragraph',
      'list',
      'list',
    ])

    // Codeblock never splits into sentences
    const codeBlock = blocks[2]
    expect(codeBlock.type).toBe('codeblock')
    if (codeBlock.type === 'codeblock') {
      expect(codeBlock.lang).toBe('ts')
      expect(codeBlock.code).toContain('这不是句子。')
    }

    const quoteBlock = blocks[3]
    expect(quoteBlock.type).toBe('paragraph')
    if (quoteBlock.type === 'paragraph') {
      expect(quoteBlock.blockquote).toBe(true)
    }

    const unordered = blocks[4]
    expect(unordered.type).toBe('list')
    if (unordered.type === 'list') {
      expect(unordered.ordered).toBe(false)
      expect(unordered.items).toHaveLength(2)
    }

    const ordered = blocks[5]
    expect(ordered.type).toBe('list')
    if (ordered.type === 'list') {
      expect(ordered.ordered).toBe(true)
      expect(ordered.items).toHaveLength(2)
    }

    const all = extractSentences(md)
    expect(all.map((s) => s.text)).toEqual([
      '欢迎来到 #Sudo',
      '第一句话。',
      '第二句话！',
      '引用一句名言。',
      '保持独立思考！',
      '列表第一项。',
      '补充一句。',
      '列表第二项',
      '有序一项。',
      '有序二项？',
    ])
    expect(all.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])

    expect(getSentence(md, 0)?.text).toBe('欢迎来到 #Sudo')
    expect(getSentence(md, 4)?.text).toBe('保持独立思考！')
    expect(getSentence(md, 9)?.text).toBe('有序二项？')
    expect(getSentence(md, -1)).toBeUndefined()
    expect(getSentence(md, 10)).toBeUndefined()
    expect(getSentence(md, 1.5)).toBeUndefined()
  })

  it('handles Chinese/English mixed boundaries, semicolons, ellipses, and consecutive punctuation', () => {
    const md =
      '这是中文句子。This is English. 真的吗？！等一下……好了；还有分号; Next? Yes!'
    const sentences = extractSentences(md)
    expect(sentences.map((s) => s.text)).toEqual([
      '这是中文句子。',
      'This is English.',
      '真的吗？！',
      '等一下……',
      '好了；',
      '还有分号;',
      'Next?',
      'Yes!',
    ])
  })

  it('attaches closing quotes and brackets to the preceding sentence without swallowing opening ASCII quotes', () => {
    const md1 = '他说：“太棒了！”接着又说：「继续加油。」（详见附录！）然后结束了。'
    expect(extractSentences(md1).map((s) => s.text)).toEqual([
      '他说：“太棒了！”',
      '接着又说：「继续加油。」',
      '（详见附录！）',
      '然后结束了。',
    ])

    const md2 = 'She said "Hello world." Then he replied \'It\'s great!\' (Really!) Done.'
    expect(extractSentences(md2).map((s) => s.text)).toEqual([
      'She said "Hello world."',
      "Then he replied 'It's great!'",
      '(Really!)',
      'Done.',
    ])

    // Opening ASCII quote immediately after Chinese terminator belongs to next sentence
    const md3 = '你好！"世界"很大。'
    expect(extractSentences(md3).map((s) => s.text)).toEqual(['你好！', '"世界"很大。'])
  })

  it('does NOT split on decimals, version numbers, abbreviations, filenames, or range operators', () => {
    const md =
      'Dr. Lin released v1.0 with pi=3.14 (e.g. Node.js, i.e. index.ts, etc. for 0..10). Next sentence works!'
    const sentences = extractSentences(md)
    expect(sentences.map((s) => s.text)).toEqual([
      'Dr. Lin released v1.0 with pi=3.14 (e.g. Node.js, i.e. index.ts, etc. for 0..10).',
      'Next sentence works!',
    ])

    const versionAtEnd = 'We upgraded to v2.0. It is 3.14x faster.'
    expect(extractSentences(versionAtEnd).map((s) => s.text)).toEqual([
      'We upgraded to v2.0.',
      'It is 3.14x faster.',
    ])
  })

  it('masks inline code, links, bold, and bare URLs so they are never split in the middle', () => {
    const md = [
      '请运行 `npm test; echo "ok!" && exit 0.` 检查结果。',
      '阅读 [Wait! What? (v1.0)](https://example.com/docs?a=1&b=2#top) 获取详情。',
      '我们强调 **不要用 eval()！否则有风险。** 请牢记。',
      '访问 https://example.com/search?q=1&lang=zh. 然后刷新。',
      '双反引号 ``a `b` c! d?`` 也不切分。',
    ].join(' ')

    const sentences = extractSentences(md)
    expect(sentences.map((s) => s.raw)).toEqual([
      '请运行 `npm test; echo "ok!" && exit 0.` 检查结果。',
      '阅读 [Wait! What? (v1.0)](https://example.com/docs?a=1&b=2#top) 获取详情。',
      '我们强调 **不要用 eval()！否则有风险。** 请牢记。',
      '访问 https://example.com/search?q=1&lang=zh.',
      '然后刷新。',
      '双反引号 ``a `b` c! d?`` 也不切分。',
    ])

    expect(sentences[0].text).toBe('请运行 npm test; echo "ok!" && exit 0. 检查结果。')
    expect(sentences[1].text).toBe('阅读 Wait! What? (v1.0) 获取详情。')
    expect(sentences[2].text).toBe('我们强调 不要用 eval()！否则有风险。 请牢记。')
    expect(sentences[5].text).toBe('双反引号 a `b` c! d? 也不切分。')
  })

  it('preserves snake_case identifiers and literal markdown inside inline code when stripping markdown', () => {
    const md = '变量 `**literal**` 与 my_snake_case_var 和 **bold_text** 共存。'
    const [s] = extractSentences(md)
    expect(s.text).toBe('变量 **literal** 与 my_snake_case_var 和 bold_text 共存。')
  })

  it('produces deterministic 16-char lowercase hex FNV-1a 64-bit hashes stable across whitespace, case, and markdown styling', () => {
    const h1 = hashSentenceText('  Hello   World!  ')
    const h2 = hashSentenceText('hello\n\tworld!')
    expect(h1).toBe(h2)
    expect(h1).toMatch(/^[0-9a-f]{16}$/)

    // Known FNV-1a 64-bit vector for empty string = offset basis cbf29ce484222325
    expect(hashSentenceText('')).toBe('cbf29ce484222325')

    // Formatting change keeping identical plain text produces same hash
    const [plain] = extractSentences('Rust 的 所有权机制 很严格。')
    const [styled] = extractSentences('**Rust** 的 `所有权机制` 很严格。')
    expect(styled.text).toBe(plain.text)
    expect(styled.hash).toBe(plain.hash)
  })

  it('handles tilde code fences, multi-line paragraphs, empty input, and deterministic repeated parses', () => {
    expect(parseArticleBlocks('')).toEqual([])
    expect(parseArticleBlocks('   \n\n---\n\n  ')).toEqual([])

    const md = [
      '## 标题二 ##',
      '',
      '这是一个跨行的',
      '普通段落。',
      '',
      '~~~python',
      'print("Not a sentence. Really!")',
      '~~~',
      '',
      '末尾一句。',
    ].join('\n')

    const first = parseArticleBlocks(md)
    const second = parseArticleBlocks(md)
    expect(first).toEqual(second)
    expect(first.map((b) => b.type)).toEqual(['heading', 'paragraph', 'codeblock', 'paragraph'])
    const sentences = extractSentences(md)
    expect(sentences.map((s) => s.text)).toEqual(['标题二', '这是一个跨行的 普通段落。', '末尾一句。'])
    expect(sentences.map((s) => s.index)).toEqual([0, 1, 2])
  })
})
