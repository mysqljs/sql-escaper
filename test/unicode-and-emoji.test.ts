import { assert, describe, it } from 'poku';
import { escapeId } from '../src/index.ts';
import { format } from './__utils__/format.ts';

describe('Unicode: text outside ASCII is written as given', () => {
  const texts = [
    {
      name: 'common emojis in string',
      sql: 'INSERT INTO posts (content) VALUES (?)',
      values: ['Hello 👋 World 🌍'],
      expected: "INSERT INTO posts (content) VALUES ('Hello 👋 World 🌍')",
    },
    {
      name: 'emoji-only string',
      sql: 'INSERT INTO reactions (emoji) VALUES (?)',
      values: ['👍'],
      expected: "INSERT INTO reactions (emoji) VALUES ('👍')",
    },
    {
      name: 'multiple emojis in sequence',
      sql: 'INSERT INTO messages (content) VALUES (?)',
      values: ['🎉🎊🎁🎈🎂'],
      expected: "INSERT INTO messages (content) VALUES ('🎉🎊🎁🎈🎂')",
    },
    {
      name: 'emoji with skin tone modifier',
      sql: 'INSERT INTO profiles (greeting) VALUES (?)',
      values: ['Hello 👋🏽 from user'],
      expected: "INSERT INTO profiles (greeting) VALUES ('Hello 👋🏽 from user')",
    },
    {
      name: 'family emoji (ZWJ sequence)',
      sql: 'INSERT INTO profiles (family) VALUES (?)',
      values: ['👨‍👩‍👧‍👦'],
      expected: "INSERT INTO profiles (family) VALUES ('👨‍👩‍👧‍👦')",
    },
    {
      name: 'flag emoji',
      sql: 'INSERT INTO users (country) VALUES (?)',
      values: ['🇧🇷'],
      expected: "INSERT INTO users (country) VALUES ('🇧🇷')",
    },
    {
      name: 'profession emoji (ZWJ)',
      sql: 'INSERT INTO profiles (job) VALUES (?)',
      values: ['👩‍💻 Developer'],
      expected: "INSERT INTO profiles (job) VALUES ('👩‍💻 Developer')",
    },
    {
      name: 'emoji with variation selector',
      sql: 'INSERT INTO t (icon) VALUES (?)',
      values: ['☀️'],
      expected: "INSERT INTO t (icon) VALUES ('☀️')",
    },
    {
      name: 'emoji in object values',
      sql: 'UPDATE users SET ?',
      values: [{ status: '🟢 Online', mood: '😊' }],
      expected: "UPDATE users SET `status` = '🟢 Online', `mood` = '😊'",
    },
    {
      name: 'emoji in array',
      sql: 'INSERT INTO reactions VALUES ?',
      values: [
        [
          [1, '👍'],
          [2, '❤️'],
          [3, '😂'],
        ],
      ],
      expected: "INSERT INTO reactions VALUES (1, '👍'), (2, '❤️'), (3, '😂')",
    },
    {
      name: 'emoji in WHERE clause',
      sql: 'SELECT * FROM posts WHERE reaction = ?',
      values: ['👍'],
      expected: "SELECT * FROM posts WHERE reaction = '👍'",
    },
    {
      name: 'simplified Chinese',
      sql: 'INSERT INTO products (name) VALUES (?)',
      values: ['苹果手机'],
      expected: "INSERT INTO products (name) VALUES ('苹果手机')",
    },
    {
      name: 'traditional Chinese',
      sql: 'INSERT INTO products (name) VALUES (?)',
      values: ['蘋果手機'],
      expected: "INSERT INTO products (name) VALUES ('蘋果手機')",
    },
    {
      name: 'Chinese with numbers',
      sql: 'INSERT INTO orders (description) VALUES (?)',
      values: ['订单号12345，共3件商品'],
      expected:
        "INSERT INTO orders (description) VALUES ('订单号12345，共3件商品')",
    },
    {
      name: 'Chinese punctuation',
      sql: 'INSERT INTO notes (text) VALUES (?)',
      values: ['你好！这是一个测试。请问，可以吗？'],
      expected:
        "INSERT INTO notes (text) VALUES ('你好！这是一个测试。请问，可以吗？')",
    },
    {
      name: 'hiragana',
      sql: 'INSERT INTO greetings (text) VALUES (?)',
      values: ['こんにちは'],
      expected: "INSERT INTO greetings (text) VALUES ('こんにちは')",
    },
    {
      name: 'katakana',
      sql: 'INSERT INTO products (name) VALUES (?)',
      values: ['コンピューター'],
      expected: "INSERT INTO products (name) VALUES ('コンピューター')",
    },
    {
      name: 'kanji',
      sql: 'INSERT INTO words (text) VALUES (?)',
      values: ['日本語'],
      expected: "INSERT INTO words (text) VALUES ('日本語')",
    },
    {
      name: 'mixed Japanese scripts',
      sql: 'INSERT INTO content (text) VALUES (?)',
      values: ['これはテスト文章です。Test 123'],
      expected:
        "INSERT INTO content (text) VALUES ('これはテスト文章です。Test 123')",
    },
    {
      name: 'Japanese with emoji',
      sql: 'INSERT INTO messages (content) VALUES (?)',
      values: ['お誕生日おめでとう🎂🎉'],
      expected:
        "INSERT INTO messages (content) VALUES ('お誕生日おめでとう🎂🎉')",
    },
    {
      name: 'hangul',
      sql: 'INSERT INTO greetings (text) VALUES (?)',
      values: ['안녕하세요'],
      expected: "INSERT INTO greetings (text) VALUES ('안녕하세요')",
    },
    {
      name: 'Korean with spaces',
      sql: 'INSERT INTO messages (content) VALUES (?)',
      values: ['감사합니다 좋은 하루 되세요'],
      expected:
        "INSERT INTO messages (content) VALUES ('감사합니다 좋은 하루 되세요')",
    },
    {
      name: 'Korean with numbers and punctuation',
      sql: 'INSERT INTO orders (note) VALUES (?)',
      values: ['주문번호: 12345, 배송중입니다!'],
      expected:
        "INSERT INTO orders (note) VALUES ('주문번호: 12345, 배송중입니다!')",
    },
    {
      name: 'Russian text',
      sql: 'INSERT INTO greetings (text) VALUES (?)',
      values: ['Привет мир'],
      expected: "INSERT INTO greetings (text) VALUES ('Привет мир')",
    },
    {
      name: 'Russian with punctuation',
      sql: 'INSERT INTO content (text) VALUES (?)',
      values: ['Как дела? Всё хорошо!'],
      expected: "INSERT INTO content (text) VALUES ('Как дела? Всё хорошо!')",
    },
    {
      name: 'Russian with numbers',
      sql: 'INSERT INTO addresses (address) VALUES (?)',
      values: ['улица Ленина, дом 42, квартира 15'],
      expected:
        "INSERT INTO addresses (address) VALUES ('улица Ленина, дом 42, квартира 15')",
    },
    {
      name: 'Ukrainian text',
      sql: 'INSERT INTO greetings (text) VALUES (?)',
      values: ['Привіт світ'],
      expected: "INSERT INTO greetings (text) VALUES ('Привіт світ')",
    },
    {
      name: 'Portuguese with accents',
      sql: 'INSERT INTO products (name) VALUES (?)',
      values: ['Ação promocional de verão'],
      expected:
        "INSERT INTO products (name) VALUES ('Ação promocional de verão')",
    },
    {
      name: 'Spanish with ñ and accents',
      sql: 'INSERT INTO content (text) VALUES (?)',
      values: ['El niño comió jamón con piña'],
      expected:
        "INSERT INTO content (text) VALUES ('El niño comió jamón con piña')",
    },
    {
      name: 'Portuguese cedilla and til',
      sql: 'INSERT INTO notes (text) VALUES (?)',
      values: ['Coração, canção, não, pão'],
      expected: "INSERT INTO notes (text) VALUES ('Coração, canção, não, pão')",
    },
    {
      name: 'French with accents',
      sql: 'INSERT INTO content (text) VALUES (?)',
      values: ['Café, résumé, naïve, façade'],
      expected:
        "INSERT INTO content (text) VALUES ('Café, résumé, naïve, façade')",
    },
    {
      name: 'French with œ and other ligatures',
      sql: 'INSERT INTO words (text) VALUES (?)',
      values: ['Cœur, bœuf, œuvre'],
      expected: "INSERT INTO words (text) VALUES ('Cœur, bœuf, œuvre')",
    },
    {
      name: 'German with umlauts',
      sql: 'INSERT INTO content (text) VALUES (?)',
      values: ['Größe, Übung, Äpfel, Öl'],
      expected: "INSERT INTO content (text) VALUES ('Größe, Übung, Äpfel, Öl')",
    },
    {
      name: 'German sharp s (ß)',
      sql: 'INSERT INTO addresses (street) VALUES (?)',
      values: ['Straße'],
      expected: "INSERT INTO addresses (street) VALUES ('Straße')",
    },
    {
      name: 'Swedish/Norwegian with å, ä, ö',
      sql: 'INSERT INTO names (name) VALUES (?)',
      values: ['Åsa Öberg'],
      expected: "INSERT INTO names (name) VALUES ('Åsa Öberg')",
    },
    {
      name: 'Danish with ø and æ',
      sql: 'INSERT INTO content (text) VALUES (?)',
      values: ['Rød grød med fløde'],
      expected: "INSERT INTO content (text) VALUES ('Rød grød med fløde')",
    },
    {
      name: 'Icelandic characters',
      sql: 'INSERT INTO words (text) VALUES (?)',
      values: ['Þórr, Ísland, ætt'],
      expected: "INSERT INTO words (text) VALUES ('Þórr, Ísland, ætt')",
    },
    {
      name: 'Arabic text',
      sql: 'INSERT INTO greetings (text) VALUES (?)',
      values: ['مرحبا بالعالم'],
      expected: "INSERT INTO greetings (text) VALUES ('مرحبا بالعالم')",
    },
    {
      name: 'Arabic with numbers',
      sql: 'INSERT INTO orders (note) VALUES (?)',
      values: ['رقم الطلب: ١٢٣٤٥'],
      expected: "INSERT INTO orders (note) VALUES ('رقم الطلب: ١٢٣٤٥')",
    },
    {
      name: 'Persian (Farsi)',
      sql: 'INSERT INTO greetings (text) VALUES (?)',
      values: ['سلام دنیا'],
      expected: "INSERT INTO greetings (text) VALUES ('سلام دنیا')",
    },
    {
      name: 'Hebrew text',
      sql: 'INSERT INTO greetings (text) VALUES (?)',
      values: ['שלום עולם'],
      expected: "INSERT INTO greetings (text) VALUES ('שלום עולם')",
    },
    {
      name: 'Hebrew with punctuation',
      sql: 'INSERT INTO content (text) VALUES (?)',
      values: ['מה שלומך? הכל בסדר!'],
      expected: "INSERT INTO content (text) VALUES ('מה שלומך? הכל בסדר!')",
    },
    {
      name: 'Hindi (Devanagari)',
      sql: 'INSERT INTO greetings (text) VALUES (?)',
      values: ['नमस्ते दुनिया'],
      expected: "INSERT INTO greetings (text) VALUES ('नमस्ते दुनिया')",
    },
    {
      name: 'Thai script',
      sql: 'INSERT INTO greetings (text) VALUES (?)',
      values: ['สวัสดีโลก'],
      expected: "INSERT INTO greetings (text) VALUES ('สวัสดีโลก')",
    },
    {
      name: 'Tamil script',
      sql: 'INSERT INTO greetings (text) VALUES (?)',
      values: ['வணக்கம் உலகம்'],
      expected: "INSERT INTO greetings (text) VALUES ('வணக்கம் உலகம்')",
    },
    {
      name: 'Greek text',
      sql: 'INSERT INTO content (text) VALUES (?)',
      values: ['Γειά σου κόσμε'],
      expected: "INSERT INTO content (text) VALUES ('Γειά σου κόσμε')",
    },
    {
      name: 'Greek with numbers',
      sql: 'INSERT INTO math (formula) VALUES (?)',
      values: ['π ≈ 3.14159'],
      expected: "INSERT INTO math (formula) VALUES ('π ≈ 3.14159')",
    },
    {
      name: 'mathematical operators',
      sql: 'INSERT INTO formulas (expr) VALUES (?)',
      values: ['α + β = γ × δ ÷ ε'],
      expected: "INSERT INTO formulas (expr) VALUES ('α + β = γ × δ ÷ ε')",
    },
    {
      name: 'currency symbols',
      sql: 'INSERT INTO prices (text) VALUES (?)',
      values: ['€100, £50, ¥1000, ₹500, ₽1000, ₿0.01'],
      expected:
        "INSERT INTO prices (text) VALUES ('€100, £50, ¥1000, ₹500, ₽1000, ₿0.01')",
    },
    {
      name: 'arrows and shapes',
      sql: 'INSERT INTO icons (symbol) VALUES (?)',
      values: ['→ ← ↑ ↓ ● ○ ■ □'],
      expected: "INSERT INTO icons (symbol) VALUES ('→ ← ↑ ↓ ● ○ ■ □')",
    },
    {
      name: 'curly double quotes',
      sql: 'INSERT INTO quotes (text) VALUES (?)',
      values: ['\u201CHello\u201D'],
      expected: "INSERT INTO quotes (text) VALUES ('\u201CHello\u201D')",
    },
    {
      name: 'curly single quotes',
      sql: 'INSERT INTO quotes (text) VALUES (?)',
      values: ['\u2018World\u2019'],
      expected: "INSERT INTO quotes (text) VALUES ('\u2018World\u2019')",
    },
    {
      name: 'guillemets (French quotes)',
      sql: 'INSERT INTO quotes (text) VALUES (?)',
      values: ['\u00ABBonjour\u00BB'],
      expected: "INSERT INTO quotes (text) VALUES ('\u00ABBonjour\u00BB')",
    },
    {
      name: 'German quotes',
      sql: 'INSERT INTO quotes (text) VALUES (?)',
      values: ['\u201EHallo\u201C'],
      expected: "INSERT INTO quotes (text) VALUES ('\u201EHallo\u201C')",
    },
    {
      name: 'English with CJK and emoji',
      sql: 'INSERT INTO posts (content) VALUES (?)',
      values: ['Hello 你好 こんにちは 안녕 👋'],
      expected:
        "INSERT INTO posts (content) VALUES ('Hello 你好 こんにちは 안녕 👋')",
    },
    {
      name: 'RTL mixed with LTR',
      sql: 'INSERT INTO messages (text) VALUES (?)',
      values: ['Hello مرحبا שלום World'],
      expected: "INSERT INTO messages (text) VALUES ('Hello مرحبا שלום World')",
    },
    {
      name: 'multiple languages in object',
      sql: 'UPDATE translations SET ?',
      values: [
        {
          en: 'Hello',
          zh: '你好',
          ja: 'こんにちは',
          ko: '안녕',
          ru: 'Привет',
          ar: 'مرحبا',
        },
      ],
      expected:
        "UPDATE translations SET `en` = 'Hello', `zh` = '你好', `ja` = 'こんにちは', `ko` = '안녕', `ru` = 'Привет', `ar` = 'مرحبا'",
    },
    {
      name: 'zero-width joiner (used in emoji sequences)',
      sql: 'INSERT INTO t (emoji) VALUES (?)',
      values: ['👨‍👩‍👧'],
      expected: "INSERT INTO t (emoji) VALUES ('👨‍👩‍👧')",
    },
    {
      name: 'non-breaking space',
      sql: 'INSERT INTO t (text) VALUES (?)',
      values: ['hello\u00A0world'],
      expected: "INSERT INTO t (text) VALUES ('hello\u00A0world')",
    },
    {
      name: 'soft hyphen',
      sql: 'INSERT INTO t (text) VALUES (?)',
      values: ['auto\u00ADmatic'],
      expected: "INSERT INTO t (text) VALUES ('auto\u00ADmatic')",
    },
    {
      name: 'full-width characters',
      sql: 'INSERT INTO t (text) VALUES (?)',
      values: ['ＡＢＣＤ１２３４'],
      expected: "INSERT INTO t (text) VALUES ('ＡＢＣＤ１２３４')",
    },
    {
      name: 'CJK characters',
      sql: 'INSERT INTO t (name) VALUES (?)',
      values: ['你好世界'],
      expected: "INSERT INTO t (name) VALUES ('你好世界')",
    },
    {
      name: 'a 4-byte emoji',
      sql: 'INSERT INTO t (content) VALUES (?)',
      values: ['Hello 🎉 World 🚀'],
      expected: "INSERT INTO t (content) VALUES ('Hello 🎉 World 🚀')",
    },
    {
      name: 'mixed scripts and symbols',
      sql: 'INSERT INTO t (text) VALUES (?)',
      values: ['Café ☕ naïve 日本語'],
      expected: "INSERT INTO t (text) VALUES ('Café ☕ naïve 日本語')",
    },
  ];

  for (const { name, sql, values, expected } of texts)
    it(`should write ${name} as given`, () => {
      const actual = format(sql, values, { unsafe: { expandObjects: true } });

      assert.strictEqual(actual, expected);
    });

  it('should write box drawing characters as given and escape only the newlines between them', () => {
    const actual = format('INSERT INTO art (drawing) VALUES (?)', [
      '┌──┐\n│  │\n└──┘',
    ]);

    assert.strictEqual(
      actual,
      "INSERT INTO art (drawing) VALUES ('┌──┐\\n│  │\\n└──┘')"
    );
  });

  it('should write a composed é and its decomposed form each as given, without normalizing either', () => {
    const composed = format('SELECT * FROM t WHERE name = ?', ['café']);
    const decomposed = format('SELECT * FROM t WHERE name = ?', ['cafe\u0301']);

    assert.strictEqual(composed, "SELECT * FROM t WHERE name = 'café'");
    assert.strictEqual(decomposed, "SELECT * FROM t WHERE name = 'cafe\u0301'");
  });
});

describe('Unicode: an identifier outside ASCII is quoted as given', () => {
  const identifiers = [
    { name: 'a Chinese name', value: '表名', expected: '`表名`' },
    { name: 'a Japanese name', value: 'テーブル', expected: '`テーブル`' },
    { name: 'a Russian name', value: 'таблица', expected: '`таблица`' },
  ];

  for (const { name, value, expected } of identifiers)
    it(`should quote ${name}`, () => {
      const actual = escapeId(value);

      assert.strictEqual(actual, expected);
    });

  it('should quote a name bound to an identifier placeholder', () => {
    const actual = format('SELECT * FROM ?? WHERE id = ?', ['用户表', 1]);

    assert.strictEqual(actual, 'SELECT * FROM `用户表` WHERE id = 1');
  });
});
