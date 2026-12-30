// Example programs shown in the dropdown on the page.

export const EXAMPLES = [
  {
    name: 'Fibonacci (recursion)',
    source: `// Press Run once. Then drag the timeline back
// and watch the call stack grow and shrink.
fn fib(n) {
  if (n < 2) {
    return n;
  }
  return fib(n - 1) + fib(n - 2);
}

let answer = fib(6);
print("fib(6) =", answer);
`,
  },
  {
    name: 'Bubble sort',
    source: `// Arrays are passed to functions by reference,
// so bubbleSort changes nums in place.
let nums = [5, 2, 9, 1, 7, 3];

fn bubbleSort(a) {
  let n = len(a);
  for (let i = 0; i < n - 1; i = i + 1) {
    for (let j = 0; j < n - 1 - i; j = j + 1) {
      if (a[j] > a[j + 1]) {
        let temp = a[j];
        a[j] = a[j + 1];
        a[j + 1] = temp;
      }
    }
  }
}

bubbleSort(nums);
print("sorted:", nums);
`,
  },
  {
    name: 'FizzBuzz',
    source: `// The classic. Step through it to see each branch.
for (let i = 1; i <= 20; i = i + 1) {
  if (i % 15 == 0) {
    print("FizzBuzz");
  } else if (i % 3 == 0) {
    print("Fizz");
  } else if (i % 5 == 0) {
    print("Buzz");
  } else {
    print(i);
  }
}
`,
  },
  {
    name: 'Closures (a counter)',
    source: `// next() keeps its own count, even after makeCounter is done.
fn makeCounter(start) {
  let count = start;
  fn next() {
    count = count + 1;
    return count;
  }
  return next;
}

let ticket = makeCounter(0);
print(ticket());
print(ticket());

let other = makeCounter(100);
print(other());
print(ticket());
`,
  },
  {
    name: 'Word frequency (map)',
    source: `// Count how many times each word shows up.
let words = ["red", "car", "cash", "car", "red", "car"];
let freq = {};

for (let i = 0; i < len(words); i = i + 1) {
  let w = words[i];
  if (has(freq, w)) {
    freq[w] = freq[w] + 1;
  } else {
    freq[w] = 1;
  }
}

print(freq);
`,
  },
  {
    name: 'Count vowels',
    source: `// Strings can be indexed like arrays.
let text = "manish builds a language from scratch";
let count = 0;

for (let i = 0; i < len(text); i = i + 1) {
  let ch = text[i];
  if (ch == "a" || ch == "e" || ch == "i" || ch == "o" || ch == "u") {
    count = count + 1;
  }
}

print(count, "vowels");
`,
  },
  {
    name: 'Functions as values',
    source: `// Functions are values: they can be stored, passed and returned.
let double = fn(n) {
  return n * 2;
};

fn applyTwice(f, x) {
  return f(f(x));
}

print(applyTwice(double, 3));
`,
  },
];
