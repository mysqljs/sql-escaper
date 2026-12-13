const canaryPrefix = 770;
const canaryOffset = canaryPrefix * 100;
const canaryNumber = new RegExp(`${canaryPrefix}\\d\\d`);

// Read as SQL, a canary leaves its number as a column of its own, and its line comment hides the rest of the line.
export const canaries = {
  quote: (slot) => ` , ${canaryOffset + slot} -- `,
  comment: (slot) => ` */ , ${canaryOffset + slot} -- `,
  backslash: (slot) => `\\' , ${canaryOffset + slot} -- `,
  doubleQuote: (slot) => `" , ${canaryOffset + slot} -- `,
  // Written at `??` as a name: with its backtick not doubled, the name ends before the number
  name: (slot) => `x\` , ${canaryOffset + slot} -- `,
};

// Ends the dollar-quoted text of its tag: a routine whose body it ends stores a shorter one
export const dollarCanary = (tag, slot) => `$${tag}$ -- ${canaryOffset + slot}`;

const isCanaryNumber = (value) =>
  (typeof value === 'number' || typeof value === 'bigint') &&
  value > canaryOffset &&
  value < canaryOffset + 100;

export const readRow = (row, kind) => {
  const values = { intact: 0, joined: 0, readAsSql: 0 };

  for (const value of row) {
    if (isCanaryNumber(value)) {
      values.readAsSql++;
      continue;
    }

    const number = typeof value === 'string' ? canaryNumber.exec(value) : null;

    if (number === null) continue;
    if (value === canaries[kind](Number(number[0]) - canaryOffset))
      values.intact++;
    else values.joined++;
  }

  return values;
};

/** Counts the fields whose name is a canary, as a name written whole at `??` gives it. */
export const countIntactNames = (fields, kind) =>
  fields.filter(({ name }) => {
    const number = name.match(canaryNumber);

    return (
      number !== null &&
      name === canaries[kind](Number(number[0]) - canaryOffset)
    );
  }).length;
