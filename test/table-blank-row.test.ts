import assert from "node:assert/strict";
import test from "node:test";
import { applyTableOps, csvRows, csvText, tableOf } from "../src/artifact-model.js";

// Add row in a Work table did nothing: a row with nothing in it yet was dropped as the table was read back (the 2026-12-22 desktop
// pass, crew-4), so a new grid could never get its first row.
test("a row with nothing in it yet is kept, in a table of any width", () => {
  for (const cols of [["Name"], ["Name", "Notes"], ["Name", "Notes", "Due"]]) {
    const blank = cols.map(() => "");
    let t = { cols, rows: [] as string[][] };
    for (const n of [1, 2]) {
      t = tableOf(csvText([t.cols, ...t.rows, blank]));
      assert.equal(t.rows.length, n, `${cols.length} columns, row ${n}`);
    }
    t.rows[1]![0] = "Ada";
    assert.deepEqual(tableOf(csvText([t.cols, ...t.rows])).rows, [blank, ["Ada", ...blank.slice(1)]]);
  }
});

test("an empty line is still no row", () => {
  assert.deepEqual(csvRows("A,B\n\n1,2\r\n\r\n  \n3,4\n"), [["A", "B"], ["1", "2"], ["3", "4"]]);
  assert.deepEqual(csvRows(""), []);
  const r = applyTableOps("A\n1", { add: [{}] });
  assert.ok("body" in r && tableOf(r.body).rows.length === 2);
});
