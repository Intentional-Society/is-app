// "1 member", "3 members". Pass the plural when it isn't the word plus "s".
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
