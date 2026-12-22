import assert from "node:assert/strict";
import test from "node:test";
import { sortRowsStably } from "./AdminDataTable.tsx";

test("P2 AdminDataTable: sortRowsStably sorts asc/desc and preserves order on ties", () => {
  const rows = [
    { id: "a", name: "Banarasi", price: 2400 },
    { id: "b", name: "Chanderi", price: 1200 },
    { id: "c", name: "Mulmul", price: 1200 },
  ];

  const asc = sortRowsStably(rows, { key: "price", dir: "asc" }, (r) => r.price);
  assert.deepEqual(
    asc.map((r) => r.id),
    ["b", "c", "a"]
  );

  const desc = sortRowsStably(rows, { key: "price", dir: "desc" }, (r) => r.price);
  assert.deepEqual(
    desc.map((r) => r.id),
    ["a", "b", "c"]
  );
});
