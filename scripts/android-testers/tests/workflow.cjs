const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const script = fs.readFileSync(path.join(__dirname, "../Code.gs"), "utf8");
const template = fs.readFileSync(path.join(__dirname, "../ReadyEmail.html"), "utf8");
const owner = "owner@example.invalid";
const tester = "tester@example.invalid";

function workflow() {
  const data = [Array(8).fill("")];
  const mail = [];
  const properties = new Map();
  let now = Date.UTC(2026, 11, 7, 13);
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const control = { member: false, unreadable: false, memberError: false, quota: 20, mailError: false };
  const sheet = {
    getName: () => "Testers",
    getParent: () => book,
    getLastRow: () => data.length,
    setColumnWidth() {},
    appendRow: row => data.push(Array.from(row)),
    getActiveRangeList: () => ({ getRanges: () => [{ getRow: () => 2, getLastRow: () => 2 }] }),
    getRange(row, col, height = 1, width = 1) {
      if (row === "H1") return this.getRange(1, 8);
      if (row === "G:G") return { clearContent: () => data.forEach(line => { line[6] = ""; }) };
      if (row === "G2:G") return { setNumberFormat() {} };
      return {
        getValue: () => data[row - 1][col - 1],
        getValues: () => data.slice(row - 1, row - 1 + height).map(line => line.slice(col - 1, col - 1 + width)),
        setValue(value) { data[row - 1][col - 1] = value; return this; },
        setFontWeight() {},
        setValues: values => values.forEach((line, i) => {
          line.forEach((value, j) => { data[row - 1 + i][col - 1 + j] = value; });
        }),
      };
    },
  };
  const book = { getSheetByName: () => sheet, getUrl: () => "https://example.invalid/sheet" };
  const ui = { alert: () => "OK", Button: { OK: "OK" }, ButtonSet: { OK_CANCEL: "OK_CANCEL" } };
  const app = vm.createContext({
    Date: Clock,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => properties.get(key),
      setProperty: (key, value) => properties.set(key, value),
    }) },
    SpreadsheetApp: { getActive: () => book, getActiveSheet: () => sheet, getUi: () => ui, flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => owner }) },
    GroupsApp: {
      getGroupByEmail() {
        if (control.unreadable) throw Error("Group access denied");
        return { hasUser(email) {
          if (email === owner) return true;
          if (control.memberError) throw Error("Member list unavailable");
          return control.member;
        } };
      },
    },
    HtmlService: {
      createTemplateFromFile: () => ({ evaluate() {
        return { getContent: () => template.replace(/<\?= (\w+) \?>/g, (_, key) => this[key]) };
      } }),
    },
    MailApp: {
      getRemainingDailyQuota: () => control.quota,
      sendEmail(message, subject, body) {
        if (control.mailError && message.to !== owner) throw Error("Unknown mail outcome");
        mail.push(typeof message === "object" ? message : { to: message, subject, body });
      },
    },
  });
  vm.runInContext(script, app);
  const submit = () => app.onFormSubmit({ namedValues: {
    "Email Address": [tester],
    "Testing ForkIt for 14 days": ["I use this Google account in the Play Store on my Android phone. I agree to keep ForkIt installed and stay opted in to the Google Play test for at least 14 days after I join."],
  } });
  return { app, control, data, mail, submit, poll: () => app.checkGroupAndNotify(), advance: ms => { now += ms; } };
}

test("email goes out on the first check that finds the member, and only once", () => {
  const { app, data, control, mail, submit, poll } = workflow();
  submit();
  submit();
  poll();
  assert.equal(data.length, 2);
  assert.equal(mail.length, 0);
  assert.equal(data[1][2], app.STATUS.pending);
  control.member = true;
  poll();
  poll();
  assert.equal(data[1][2], app.STATUS.ready);
  assert.ok(data[1][3] && data[1][4]);
  assert.equal(mail.length, 1);
  for (const copy of [mail[0].body, mail[0].htmlBody]) {
    for (const link of [app.CONFIG.signupUrl, app.CONFIG.optInUrl, app.CONFIG.playStoreUrl]) assert.ok(copy.includes(link));
    assert.doesNotMatch(copy, /groups\.google\.com|claude\.ai/);
    assert.doesNotMatch(copy, /already (installed|have)|you.re all set/i);
    assert.match(copy, /same Google account.*opt in on Google Play/);
    assert.match(copy, /stay opted in/);
    assert.match(copy, /about 5 minutes/);
    assert.match(copy, /Item not found/);
    assert.match(copy, /Force stop/);
    assert.ok(copy.indexOf(app.CONFIG.optInUrl) < copy.indexOf("5 minutes") && copy.indexOf("5 minutes") < copy.indexOf(app.CONFIG.playStoreUrl));
  }
});

test("a row left waiting by the earlier version is sent", () => {
  const { app, data, control, mail, poll } = workflow();
  data.push([tester, "", "Waiting for Play", new Date(), "", "", new Date()]);
  control.member = true;
  poll();
  assert.equal(data[1][2], app.STATUS.ready);
  assert.equal(mail.length, 1);
});

test("lookup failure is visible, blocks automatic sending, and alerts once per outage", () => {
  const { app, control, data, mail, submit, poll } = workflow();
  submit();
  control.member = true;
  control.unreadable = true;
  poll();
  poll();
  assert.match(data[0][7], /Group check failed/);
  assert.match(data[1][5], /Membership check failed/);
  assert.deepEqual(mail.map(m => m.to), [owner]);
  control.unreadable = false;
  control.memberError = true;
  poll();
  assert.equal(mail.length, 1);
  control.memberError = false;
  poll();
  assert.equal(data[0][7], "Group check OK");
  assert.equal(data[1][2], app.STATUS.ready);
  control.unreadable = true;
  poll();
  assert.equal(mail.filter(m => m.subject.includes("needs attention")).length, 2);
});

test("manual confirmation during an outage sends once", () => {
  const { app, control, data, mail, submit, poll } = workflow();
  submit();
  control.unreadable = true;
  poll();
  assert.equal(mail.filter(m => m.to === tester).length, 0);
  app.confirmSelectedMembers();
  app.confirmSelectedMembers();
  poll();
  assert.equal(data[1][2], app.STATUS.ready);
  assert.equal(mail.filter(m => m.to === tester).length, 1);
});

test("known nonmembership overrides owner confirmation", () => {
  const { app, control, data, mail, submit, poll } = workflow();
  submit();
  app.confirmSelectedMembers();
  assert.equal(data[1][2], app.STATUS.pending);
  assert.equal(mail.length, 0);
  control.member = true;
  poll();
  assert.equal(mail.length, 1);
});

test("a manual Already testing row stays out of the queue when the same address submits the form", () => {
  const { app, control, data, mail, submit, poll } = workflow();
  data.push(["  " + tester.toUpperCase() + " ", "", app.STATUS.alreadyTesting, "", "", ""]);
  control.member = true;
  submit();
  poll();
  poll();
  assert.equal(data.length, 2);
  assert.equal(data[1][2], "Already testing");
  assert.equal(mail.length, 0);
});

test("quota depletion retries, an ambiguous delivery needs owner review", () => {
  const { app, control, data, mail, submit, poll } = workflow();
  submit();
  control.member = true;
  control.quota = 0;
  poll();
  assert.equal(data[1][2], app.STATUS.pending);
  control.quota = 20;
  control.mailError = true;
  poll();
  assert.equal(data[1][2], app.STATUS.sending);
  control.mailError = false;
  poll();
  assert.equal(mail.length, 1);
  assert.equal(mail[0].to, owner);
  assert.match(mail[0].body, /Check install email delivery/);
});

test("24 hours is inclusive; duplicate rows and poll retries send one reminder per address", () => {
  const { app, control, data, mail, submit, poll, advance } = workflow();
  submit();
  data.push(["  " + tester.toUpperCase() + " ", data[1][1], app.STATUS.pending, "", "", ""]);
  advance(app.DAY_MS - 1);
  poll();
  assert.equal(mail.length, 0);
  advance(1);
  poll();
  poll();
  const reminders = mail.filter(m => m.to === tester);
  assert.equal(reminders.length, 1);
  assert.doesNotMatch(reminders[0].body, /already (installed|have)|you.re all set/i);
  assert.ok(reminders[0].body.indexOf(app.CONFIG.groupJoinUrl) >= 0);
  assert.ok(reminders[0].body.indexOf(app.CONFIG.optInUrl) > reminders[0].body.indexOf(app.CONFIG.groupJoinUrl));
  assert.ok(data[1][6].getTime());
  assert.equal(data[1][2], app.STATUS.pending);
  assert.equal(mail.filter(m => m.to === owner).length, 1);
  advance(app.DAY_MS);
  poll();
  assert.equal(mail.filter(m => m.to === tester).length, 1);
  assert.equal(mail.filter(m => m.to === owner).length, 2);
  data[2][2] = ""; // Pause the duplicate as instructed on the sheet.
  control.member = true;
  poll();
  assert.equal(data[1][2], app.STATUS.ready);
  assert.equal(mail.filter(m => m.subject === app.CONFIG.subject).length, 1);
});

test("an overdue member, a paused signup and someone already testing get no reminder", () => {
  const { app, control, data, mail, submit, poll, advance } = workflow();
  submit();
  data.push(["paused@example.invalid", data[1][1], "", "", "", ""]);
  data.push(["known@example.invalid", data[1][1], app.STATUS.alreadyTesting, "", "", ""]);
  advance(app.DAY_MS);
  control.member = true;
  poll();
  assert.deepEqual(mail.map(m => m.subject), [app.CONFIG.subject]);
});

test("unknown membership and zero mail quota defer reminders; an uncertain send is never repeated", () => {
  const { app, control, data, mail, submit, poll, advance } = workflow();
  submit();
  advance(app.DAY_MS);
  control.memberError = true;
  poll();
  assert.ok(!data[1][6]);
  control.memberError = false;
  control.quota = 0;
  poll();
  assert.ok(!data[1][6]);
  control.quota = 20;
  control.mailError = true;
  poll();
  assert.equal(data[1][6], app.CHECK_REMINDER);
  control.mailError = false;
  advance(app.DAY_MS);
  poll();
  assert.equal(mail.filter(m => m.to === tester).length, 0);
  assert.match(mail[mail.length - 1].body, /Check reminder delivery/);
  control.member = true;
  poll();
  assert.equal(data[1][2], app.STATUS.ready);
});

test("a manual Pending row starts its clock at first observation; legacy send times are discarded only once", () => {
  const { app, data, mail, poll, advance } = workflow();
  data[0][6] = "Send after";
  data.push([tester, "", app.STATUS.pending, "", "", "", new Date()]);
  poll();
  assert.equal(data[0][6], app.REMINDER_HEADER);
  assert.ok(data[1][1].getTime());
  assert.equal(data[1][6], "");
  assert.equal(mail.length, 0);
  advance(app.DAY_MS);
  poll();
  const sent = data[1][6];
  poll();
  assert.equal(data[1][6], sent);
  assert.equal(mail.filter(m => m.to === tester).length, 1);
});
