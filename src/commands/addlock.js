/**
 * DOSK V1 — /addlock — قفل عدد المجموعة (20ms + حذف رسائل البوت)
 * Copyright © 2025 DJAMEL — v4.0 EVENT-DRIVEN
 */

"use strict";

const fs = require("fs-extra");
const path = require("path");
const axios = require("axios");

/* ========================================================================= */
/* SETTINGS                                                                  */
/* ========================================================================= */

const DATA_FILE = path.join(
  process.cwd(),
  "database",
  "data",
  "addLockConfig.json"
);

const MAX_GROUP_MEMBERS = 250;

const ADD_TIMEOUT = 12000;
const INFO_TIMEOUT = 10000;

// سرعة المحاولات والإعادة بالمللي ثانية (20ms)
const STEP_DELAY_MS = 20;
const RETRY_MIN = 20;
const RETRY_MAX = 20;

// حذف رسالة البوت (0 = فوري، أو ضع رقماً بالمللي ثانية مثل 20)
const AUTO_DELETE_BOT_MESSAGES = true;
const DELETE_BOT_REPLY_DELAY_MS = 0;

fs.ensureDirSync(path.dirname(DATA_FILE));

/* ========================================================================= */
/* GLOBAL MEMORY                                                             */
/* ========================================================================= */

function readConfigFile() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      return {};
    }

    const raw = fs.readFileSync(DATA_FILE, "utf8");
    if (!raw.trim()) {
      return {};
    }

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    return parsed;
  } catch (error) {
    global.log?.warn?.("ADDLOCK", `تعذر قراءة ملف AddLock: ${error.message}`);
    return {};
  }
}

if (!global._addLockConfigV3 || typeof global._addLockConfigV3 !== "object") {
  global._addLockConfigV3 =
    global._addLockConfig && typeof global._addLockConfig === "object"
      ? global._addLockConfig
      : readConfigFile();
}

global._addLockConfig = global._addLockConfigV3;

if (!global._addLockRuntimeV3) {
  global._addLockRuntimeV3 = new Map();
}

global._addLockApiV3 = global._addLockApiV3 || null;

function loadConfig() {
  return global._addLockConfigV3;
}

function saveConfig(cfg) {
  global._addLockConfigV3 = cfg;
  global._addLockConfig = cfg;

  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(cfg, null, 2), "utf8");
  } catch (error) {
    global.log?.warn?.("ADDLOCK", `فشل حفظ AddLock: ${error.message}`);
  }
}

/* ========================================================================= */
/* HELPERS                                                                   */
/* ========================================================================= */

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
}

function normalizeUID(value) {
  if (value && typeof value === "object") {
    value = value.id || value.userID || value.fbId || value.uid || "";
  }

  return String(value || "")
    .trim()
    .replace(/^["'<>\[\]()]+|["'<>\[\](),]+$/g, "");
}

function uniqueIDs(values) {
  return [
    ...new Set(
      (Array.isArray(values) ? values : [])
        .map(normalizeUID)
        .filter(Boolean)
    )
  ];
}

function errorText(error) {
  return String(error?.message || error?.error || error || "");
}

function runtimeFor(tid) {
  const key = String(tid);
  let state = global._addLockRuntimeV3.get(key);

  if (!state) {
    state = {
      running: false,
      timer: null,
      retryMs: RETRY_MIN,
      queue: 0,
      lastRun: 0
    };

    global._addLockRuntimeV3.set(key, state);
  }

  return state;
}

function deleteMessageById(api, messageID) {
  if (!AUTO_DELETE_BOT_MESSAGES || !messageID) return;
  if (typeof api?.unsendMessage !== "function") return;

  const runDelete = () => {
    try {
      api.unsendMessage(String(messageID), () => {});
    } catch (_) {}
  };

  if (DELETE_BOT_REPLY_DELAY_MS > 0) {
    setTimeout(runDelete, DELETE_BOT_REPLY_DELAY_MS);
  } else {
    runDelete();
  }
}

async function replyAndDelete(api, event, message, text) {
  let sent = null;

  try {
    if (typeof message?.reply === "function") {
      sent = await message.reply(text);
    } else if (typeof api?.sendMessage === "function") {
      sent = await new Promise(resolve => {
        api.sendMessage(text, event.threadID, (err, info) => resolve(err ? null : info), event.messageID);
      });
    }
  } catch (_) {
    sent = null;
  }

  const msgId =
    sent?.messageID ||
    sent?.messageId ||
    sent?.id ||
    (typeof sent === "string" ? sent : null);

  deleteMessageById(api, msgId);
  return sent;
}

/* ========================================================================= */
/* CONFIG NORMALIZATION                                                      */
/* ========================================================================= */

function normalizeGroup(data) {
  if (!data || typeof data !== "object") {
    return {
      enabled: false,
      accounts: [],
      links: [],
      pending: 0,
      lastEventAt: 0,
      lastSuccessAt: 0,
      retryAt: 0
    };
  }

  let accounts = [];

  if (Array.isArray(data.accounts)) {
    accounts = uniqueIDs(data.accounts);
  }

  if (!accounts.length && Array.isArray(data.links)) {
    accounts = uniqueIDs(data.links);
  }

  data.accounts = accounts;
  data.links = accounts.slice();
  data.enabled = Boolean(data.enabled);
  data.pending = 0;
  data.lastEventAt = Number(data.lastEventAt) || 0;
  data.lastSuccessAt = Number(data.lastSuccessAt) || 0;
  data.retryAt = Number(data.retryAt) || 0;

  return data;
}

function normalizeAllConfig() {
  const cfg = loadConfig();
  let changed = false;

  for (const tid of Object.keys(cfg)) {
    const before = JSON.stringify(cfg[tid]);
    cfg[tid] = normalizeGroup(cfg[tid]);
    const after = JSON.stringify(cfg[tid]);

    if (before !== after) {
      changed = true;
    }
  }

  if (changed) {
    saveConfig(cfg);
  }

  return cfg;
}

/* ========================================================================= */
/* ADMIN                                                                     */
/* ========================================================================= */

function isBotAdmin(id) {
  const botConfig = global.GoatBot?.config || global.config || {};
  const sid = String(id || "");
  if (!sid) return false;

  const admins = [
    botConfig.ownerID,
    ...(Array.isArray(botConfig.superAdminBot) ? botConfig.superAdminBot : []),
    ...(Array.isArray(botConfig.adminBot) ? botConfig.adminBot : []),
    ...(Array.isArray(botConfig.admins) ? botConfig.admins : [])
  ]
    .filter(Boolean)
    .map(String);

  if (!admins.length) {
    return true;
  }

  return admins.includes(sid);
}

/* ========================================================================= */
/* FACEBOOK URL -> UID                                                       */
/* ========================================================================= */

function extractUID(raw) {
  const s = String(raw || "")
    .trim()
    .replace(/^["'<>\[\]()]+|["'<>\[\](),]+$/g, "");

  if (/^\d{8,20}$/.test(s)) {
    return s;
  }

  const profile = s.match(
    /(?:https?:\/\/)?(?:www\.|m\.|mbasic\.)?facebook\.com\/profile\.php\?[^#]*?(?:^|&)id=(\d{8,20})(?:&|#|$)/i
  );
  if (profile?.[1]) {
    return profile[1];
  }

  const queryID = s.match(/[?&]id=(\d{8,20})(?:[&#]|$)/i);
  if (queryID?.[1]) {
    return queryID[1];
  }

  const numericPath = s.match(
    /(?:https?:\/\/)?(?:www\.|m\.|mbasic\.)?facebook\.com\/(\d{8,20})(?:[/?#]|$)/i
  );
  if (numericPath?.[1]) {
    return numericPath[1];
  }

  return null;
}

async function resolveFacebookUID(raw) {
  const direct = extractUID(raw);
  if (direct) {
    return direct;
  }

  let input = String(raw || "")
    .trim()
    .replace(/^["'<>\[\]()]+|["'<>\[\](),]+$/g, "");

  if (/^@?[a-zA-Z0-9._-]+$/.test(input)) {
    input = `https://www.facebook.com/${input.replace(/^@/, "")}`;
  }

  const match = input.match(
    /(?:https?:\/\/)?(?:www\.|m\.|mbasic\.)?facebook\.com\/([^/?#]+)/i
  );
  if (!match) {
    return null;
  }

  const username = match[1].replace(/^@/, "").trim();
  if (
    !username ||
    [
      "profile.php",
      "groups",
      "pages",
      "events",
      "watch",
      "share",
      "sharer",
      "marketplace"
    ].includes(username.toLowerCase())
  ) {
    return null;
  }

  try {
    const response = await axios.get(
      `https://www.facebook.com/${encodeURIComponent(username)}`,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36"
        },
        timeout: 9000,
        maxRedirects: 4
      }
    );

    const html = String(response.data || "");
    const patterns = [
      /"userID"\s*:\s*"(\d+)"/i,
      /"USER_ID"\s*:\s*"(\d+)"/i,
      /"profile_id"\s*:\s*"(\d+)"/i,
      /"entity_id"\s*:\s*"(\d+)"/i,
      /"entity_id"\s*:\s*(\d+)/i
    ];

    for (const pattern of patterns) {
      const found = html.match(pattern);
      if (found?.[1]) {
        return found[1];
      }
    }
  } catch (error) {
    global.log?.warn?.("ADDLOCK", `تعذر حل الرابط ${input}: ${error.message}`);
  }

  return null;
}

/* ========================================================================= */
/* API: ADD USER & THREAD INFO                                               */
/* ========================================================================= */

function addUserToGroup(api, uid, tid) {
  return new Promise((resolve, reject) => {
    if (typeof api?.addUserToGroup !== "function") {
      reject(new Error("addUserToGroup غير مدعوم"));
      return;
    }

    let finished = false;
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      reject(new Error(`addUserToGroup timeout بعد ${ADD_TIMEOUT / 1000} ثانية`));
    }, ADD_TIMEOUT);

    const done = error => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };

    try {
      api.addUserToGroup(String(uid), String(tid), done);
    } catch (error) {
      done(error);
    }
  });
}

function getThreadInfo(api, tid) {
  return new Promise((resolve, reject) => {
    if (typeof api?.getThreadInfo !== "function") {
      reject(new Error("getThreadInfo غير مدعوم"));
      return;
    }

    let finished = false;
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      reject(new Error(`getThreadInfo timeout بعد ${INFO_TIMEOUT / 1000} ثانية`));
    }, INFO_TIMEOUT);

    const done = (error, info) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(info || {});
    };

    try {
      api.getThreadInfo(String(tid), done);
    } catch (error) {
      done(error);
    }
  });
}

function getParticipantIDs(info) {
  const list = info?.participantIDs || info?.participantIds || info?.participants;
  if (!Array.isArray(list)) {
    throw new Error("Messenger لم يرجع قائمة أعضاء صالحة");
  }
  return uniqueIDs(list);
}

async function isMemberConfirmed(api, tid, uid) {
  try {
    const info = await getThreadInfo(api, tid);
    const members = new Set(getParticipantIDs(info));
    return members.has(String(uid));
  } catch (_) {
    return false;
  }
}

/* ========================================================================= */
/* ERRORS & ACCOUNT MEMORY                                                   */
/* ========================================================================= */

function isAlreadyMember(error) {
  return /already|already\s+(in|a)\s+group|exists|member|participant|موجود|مضاف|عضو/i.test(
    errorText(error)
  );
}

function isGroupFull(error) {
  return /full|maximum|limit|too many|capacity|member.?limit|ممتل|الحد/i.test(
    errorText(error)
  );
}

function removeConfirmedAccount(tid, uid) {
  const cfg = loadConfig();
  const key = String(tid);
  const data = cfg[key];
  if (!data) return false;

  const target = String(uid);
  const before = uniqueIDs(data.accounts);
  const after = before.filter(id => String(id) !== target);

  if (before.length === after.length) {
    return false;
  }

  data.accounts = after;
  data.links = after.slice();
  saveConfig(cfg);
  return true;
}

function rotateFailedAccount(tid, uid) {
  const cfg = loadConfig();
  const key = String(tid);
  const data = cfg[key];
  if (!data) return;

  const target = String(uid);
  const list = uniqueIDs(data.accounts);
  const rest = list.filter(id => String(id) !== target);

  if (rest.length !== list.length) {
    rest.push(target);
  }

  data.accounts = rest;
  data.links = rest.slice();
  saveConfig(cfg);
}

/* ========================================================================= */
/* EVENT QUEUE & WORKER                                                      */
/* ========================================================================= */

function queueLeaveEvent(tid) {
  const state = runtimeFor(tid);
  state.queue = Math.max(0, Number(state.queue || 0)) + 1;
  state.lastEventAt = Date.now();
  return state.queue;
}

function consumeLeaveEvent(tid) {
  const state = runtimeFor(tid);
  state.queue = Math.max(0, Number(state.queue || 0) - 1);
  return state.queue;
}

async function attemptAccount(api, tid, uid) {
  const key = String(tid);
  const candidate = String(uid);

  try {
    global.log?.info?.("ADDLOCK", `⚡ محاولة إضافة ${candidate} إلى ${key} (20ms)`);
    await addUserToGroup(api, candidate, key);

    const confirmed = await isMemberConfirmed(api, key, candidate);
    if (confirmed) {
      removeConfirmedAccount(key, candidate);
      const cfg = loadConfig();
      if (cfg[key]) {
        cfg[key].lastSuccessAt = Date.now();
        cfg[key].retryAt = 0;
      }
      saveConfig(cfg);

      global.log?.info?.("ADDLOCK", `✅ تمت إضافة ${candidate} وتأكيد وجوده في ${key}`);
      return { status: "success", uid: candidate };
    }

    global.log?.warn?.("ADDLOCK", `⚠️ تمت محاولة إضافة ${candidate} لكن لم يتم تأكيد العضوية`);
    return { status: "uncertain", uid: candidate };
  } catch (error) {
    if (isAlreadyMember(error)) {
      const confirmed = await isMemberConfirmed(api, key, candidate);
      if (confirmed) {
        removeConfirmedAccount(key, candidate);
        global.log?.info?.("ADDLOCK", `ℹ️ ${candidate} موجود بالفعل وتم تأكيده`);
        return { status: "success-existing", uid: candidate };
      }
      return { status: "uncertain", uid: candidate };
    }

    if (isGroupFull(error)) {
      global.log?.info?.("ADDLOCK", `⛔ المجموعة ${key} ممتلئة (الحد ${MAX_GROUP_MEMBERS})`);
      return { status: "full", uid: candidate };
    }

    global.log?.warn?.("ADDLOCK", `❌ فشل إضافة ${candidate}: ${errorText(error)}`);
    return { status: "failed", uid: candidate, error };
  }
}

async function runWorker(api, tid) {
  const key = String(tid);
  const state = runtimeFor(key);

  if (state.running) return;
  state.running = true;
  state.lastRun = Date.now();

  try {
    while (state.queue > 0) {
      const cfg = loadConfig();
      const data = cfg[key];
      if (!data?.enabled) return;

      normalizeGroup(data);
      const accounts = uniqueIDs(data.accounts);

      if (!accounts.length) {
        global.log?.warn?.("ADDLOCK", `⚠️ لا توجد حسابات في قائمة ${key}`);
        scheduleRetry(api, key);
        return;
      }

      let completed = false;

      for (const candidate of accounts) {
        const latest = loadConfig()[key];
        if (!latest?.enabled) return;

        if (!uniqueIDs(latest.accounts).includes(String(candidate))) {
          continue;
        }

        const result = await attemptAccount(api, key, candidate);

        if (result.status === "success" || result.status === "success-existing") {
          consumeLeaveEvent(key);
          state.retryMs = RETRY_MIN;
          completed = true;
          await sleep(STEP_DELAY_MS);
          break;
        }

        if (result.status === "failed") {
          rotateFailedAccount(key, candidate);
          await sleep(STEP_DELAY_MS);
          continue;
        }

        if (result.status === "uncertain" || result.status === "full") {
          scheduleRetry(api, key);
          return;
        }
      }

      if (completed) continue;

      scheduleRetry(api, key);
      return;
    }
  } catch (error) {
    global.log?.warn?.("ADDLOCK", `Worker error ${key}: ${errorText(error)}`);
    scheduleRetry(api, key);
  } finally {
    state.running = false;
  }
}

function scheduleRetry(api, tid) {
  const key = String(tid);
  const state = runtimeFor(key);

  if (state.timer || state.queue <= 0) return;

  const cfg = loadConfig();
  const data = cfg[key];
  if (!data?.enabled) return;

  state.retryMs = RETRY_MIN;

  state.timer = setTimeout(() => {
    state.timer = null;
    runWorker(api, key).catch(() => scheduleRetry(api, key));
  }, STEP_DELAY_MS);
}

function startRuntime(api) {
  global._addLockApiV3 = api || global._addLockApiV3;
}

/* ========================================================================= */
/* COMMAND PARSER                                                            */
/* ========================================================================= */

function parseCommand(args, currentTid) {
  const first = String(args[0] || "").trim();

  const explicit = first.match(/^(?:group|groupid|g)\s*:\s*(\d{8,30})$/i);
  if (explicit) {
    return {
      targetTid: explicit[1],
      values: args.slice(1),
      activateOnly: args.length === 1
    };
  }

  if (/^(?:group|groupid|g)$/i.test(first) && /^\d{8,30}$/.test(String(args[1] || ""))) {
    return {
      targetTid: String(args[1]),
      values: args.slice(2),
      activateOnly: args.length === 2
    };
  }

  return {
    targetTid: String(currentTid),
    values: args.slice(),
    activateOnly: false
  };
}

/* ========================================================================= */
/* MODULE                                                                    */
/* ========================================================================= */

module.exports = {
  config: {
    name: "addlock",
    aliases: ["قفل-الأعضاء", "memberlock"],
    version: "4.0",
    author: "DJAMEL",
    countDown: 5,
    role: 2,
    category: "management",
    description: "تعويض فوري (20ms) عند مغادرة أو طرد عضو مع حذف رسائل البوت",
    guide: {
      ar:
        "{pn} UID/رابط ... — المجموعة الحالية\n" +
        "{pn} Group:GROUP_ID UID/رابط ... — مجموعة أخرى\n" +
        "{pn} Group:GROUP_ID — تفعيل مجموعة محفوظة\n" +
        "{pn} on | off | status | list | clear"
    }
  },

  onStart: async function ({ api, event, args, message }) {
    startRuntime(api);
    normalizeAllConfig();

    if (!isBotAdmin(event?.senderID)) {
      return;
    }

    const currentTid = String(event?.threadID || "");
    const cfg = loadConfig();
    const listArgs = Array.isArray(args) ? args : [];
    const sub = String(listArgs[0] || "").toLowerCase();

    if (sub === "on" || sub === "تفعيل") {
      if (!cfg[currentTid]) {
        return replyAndDelete(api, event, message, "❌ لا توجد إعدادات لهذه المجموعة.");
      }

      normalizeGroup(cfg[currentTid]);
      cfg[currentTid].enabled = true;
      saveConfig(cfg);

      return replyAndDelete(
        api,
        event,
        message,
        "✅ تم تفعيل AddLock (20ms) — سيعوّض عند مغادرة أو طرد عضو."
      );
    }

    if (sub === "off" || sub === "إيقاف") {
      if (cfg[currentTid]) {
        cfg[currentTid].enabled = false;
        saveConfig(cfg);
      }

      return replyAndDelete(api, event, message, "🔓 تم إيقاف AddLock.");
    }

    if (sub === "status" || sub === "حالة") {
      const data = cfg[currentTid];
      if (!data) {
        return replyAndDelete(api, event, message, "⏹ AddLock غير مجهّز لهذه المجموعة.");
      }

      normalizeGroup(data);
      return replyAndDelete(
        api,
        event,
        message,
        "🔒 AddLock\n" +
          `الحالة: ${data.enabled ? "✅ مفعّل (20ms)" : "⏹ موقوف"}\n` +
          `الحسابات في القائمة: ${data.accounts.length}\n` +
          `آخر إضافة: ${
            data.lastSuccessAt
              ? new Date(data.lastSuccessAt).toLocaleString()
              : "لا يوجد"
          }`
      );
    }

    if (sub === "list" || sub === "قائمة") {
      const entries = Object.entries(cfg);
      if (!entries.length) {
        return replyAndDelete(api, event, message, "📋 لا توجد مجموعات محفوظة.");
      }

      const lines = ["📋 AddLock"];
      for (const [id, data] of entries) {
        normalizeGroup(data);
        lines.push(
          `${data.enabled ? "✅" : "⏹"} ${id} | الحسابات: ${data.accounts.length}`
        );
      }

      return replyAndDelete(api, event, message, lines.join("\n"));
    }

    if (sub === "clear" || sub === "مسح") {
      delete cfg[currentTid];
      const state = runtimeFor(currentTid);
      if (state.timer) {
        clearTimeout(state.timer);
        state.timer = null;
      }
      state.queue = 0;
      saveConfig(cfg);

      return replyAndDelete(api, event, message, "✅ تم مسح AddLock لهذه المجموعة.");
    }

    const parsed = parseCommand(listArgs, currentTid);
    const targetTid = String(parsed.targetTid);

    if (parsed.activateOnly) {
      if (!cfg[targetTid]) {
        return replyAndDelete(api, event, message, "❌ هذه المجموعة غير مجهّزة بعد.");
      }

      normalizeGroup(cfg[targetTid]);
      cfg[targetTid].enabled = true;
      saveConfig(cfg);

      return replyAndDelete(
        api,
        event,
        message,
        `✅ تم تفعيل AddLock للمجموعة ${targetTid} (20ms).`
      );
    }

    const values = parsed.values;
    if (!values.length) {
      return replyAndDelete(api, event, message, "❌ أرسل UID أو رابط حساب.");
    }

    const resolved = [];
    const failed = [];

    for (const raw of values) {
      const uid = await resolveFacebookUID(raw);
      if (uid) {
        resolved.push(uid);
      } else {
        failed.push(String(raw));
      }
    }

    const clean = uniqueIDs(resolved);
    if (!clean.length) {
      return replyAndDelete(
        api,
        event,
        message,
        "❌ لم يتم العثور على UID صالح.\nمثال:\n/addlock https://www.facebook.com/profile.php?id=61590418749973"
      );
    }

    if (!cfg[targetTid]) {
      cfg[targetTid] = {
        enabled: true,
        accounts: [],
        links: [],
        pending: 0,
        lastEventAt: 0,
        lastSuccessAt: 0,
        retryAt: 0
      };
    }

    normalizeGroup(cfg[targetTid]);
    cfg[targetTid].accounts = uniqueIDs([...cfg[targetTid].accounts, ...clean]);
    cfg[targetTid].links = cfg[targetTid].accounts.slice();
    cfg[targetTid].enabled = true;
    saveConfig(cfg);

    let reply =
      "✅ تم تجهيز وتفعيل AddLock مباشرة (20ms)\n" +
      `📌 المجموعة: ${targetTid}\n` +
      `👤 الحسابات المحفوظة: ${cfg[targetTid].accounts.length}`;

    if (failed.length) {
      reply += `\n⚠️ تعذر حل ${failed.length} رابط، ولم يتم حذف الحسابات القديمة.`;
    }

    return replyAndDelete(api, event, message, reply);
  },

  onEvent: async function ({ api, event }) {
    startRuntime(api);

    const tid = String(event?.threadID || "");
    if (!tid) return;

    const cfg = loadConfig();
    const data = cfg[tid];
    if (!data?.enabled) return;

    normalizeGroup(data);

    const type = String(event?.logMessageType || event?.type || "");
    const isLeave =
      type === "log:unsubscribe" ||
      type === "log:thread-remove-members" ||
      (type === "event" &&
        (event?.logMessageType === "log:unsubscribe" ||
          event?.logMessageType === "log:thread-remove-members"));

    if (!isLeave) return;

    const logData = event?.logMessageData || {};
    const left = normalizeUID(
      logData.leftParticipantFbId ||
        logData.removedParticipantFbId ||
        (Array.isArray(logData.removed_participants)
          ? logData.removed_participants[0]
          : null) ||
        (Array.isArray(logData.participants) ? logData.participants[0] : null)
    );

    global.log?.info?.("ADDLOCK", `🚪 مغادرة ${left || "عضو"} من ${tid}`);

    queueLeaveEvent(tid);
    runWorker(api, tid).catch(error => {
      global.log?.warn?.("ADDLOCK", `Worker بعد المغادرة ${tid}: ${errorText(error)}`);
      scheduleRetry(api, tid);
    });
  },

  reconcile: async function (api, tid) {
    startRuntime(api);

    const key = String(tid);
    const cfg = loadConfig();
    if (!cfg[key]?.enabled) return;

    return runWorker(api, key);
  }
};
