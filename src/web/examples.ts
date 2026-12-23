export const TRACES = {
  JavaScript: `TypeError: Cannot read properties of undefined (reading 'price')
    at Array.reduce (<anonymous>)
    at sumBy (/app/node_modules/lodash/lodash.js:16480:12)
    at cartTotal (/app/src/cart/total.ts:27:31)
    at checkout (/app/src/routes/checkout.ts:58:17)
    at Layer.handle (/app/node_modules/express/lib/router/layer.js:95:5)
    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)`,
  Python: `Traceback (most recent call last):
  File "/app/main.py", line 14, in <module>
    report = build_report("sales.csv")
  File "/app/reports/build.py", line 31, in build_report
    totals = summarise(rows)
  File "/app/reports/summary.py", line 9, in summarise
    return int(row["amount"])
ValueError: invalid literal for int() with base 10: '1,250'`,
  Java: `org.springframework.web.util.NestedServletException: Request processing failed
	at org.springframework.web.servlet.FrameworkServlet.doPost(FrameworkServlet.java:909)
	at org.apache.catalina.core.StandardWrapper.service(StandardWrapper.java:590)
Caused by: java.lang.NullPointerException: Cannot invoke "Customer.getEmail()" because "customer" is null
	at com.shop.orders.ReceiptService.send(ReceiptService.java:44)
	at com.shop.orders.OrderController.place(OrderController.java:71)
	at java.base/java.lang.reflect.Method.invoke(Method.java:580)`,
};

export const CODE = `import { readFile } from 'node:fs/promises';

export interface Row {
  sku: string;
  amount: number;
  refunded?: boolean;
}

/** Splits one CSV line, keeping commas that are inside quotes. */
export function splitLine(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) {
      cells.push(cell);
      cell = '';
    } else cell += char;
  }
  return [...cells, cell];
}

export async function loadRows(path: string): Promise<Row[]> {
  // TODO: stream large files
  const text = await readFile(path, 'utf8');
  return text
    .split('\\n')
    .slice(1)
    .map(splitLine)
    .map(([sku, amount, refunded]) => ({
      sku,
      amount: Number(amount),
      refunded: refunded === 'yes',
    }));
}

export const total = (rows: Row[]) =>
  rows.reduce((sum, row) => (row.refunded ? sum : sum + row.amount), 0);
`;

export const DIFF = `diff --git a/src/mail/send.ts b/src/mail/send.ts
index 3f1c2aa..9b7e410 100644
--- a/src/mail/send.ts
+++ b/src/mail/send.ts
@@ -8,6 +8,12 @@ import { client } from './client';
 export async function sendReceipt(order: Order) {
-  await client.send(receiptFor(order));
+  console.log('sending', order.id);
+  const mailPassword = 'demo-Kx82mQvL';
+  for (let attempt = 1; attempt <= 3; attempt++) {
+    const result = await client.send(receiptFor(order));
+    if (result.ok) return;
+  }
+  throw new Error(\`Receipt for \${order.id} was not sent\`);
 }
 
 export function receiptFor(order: Order) {
   return template('receipt', order);
`;
