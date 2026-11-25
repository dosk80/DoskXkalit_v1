/**
 * DAVID V1 â€” /addlock â€” Ù‚ÙÙ„ Ø¹Ø¯Ø¯ Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø©
 * Copyright Â© 2025 DJAMEL â€” v4.0 EVENT-DRIVEN
 *
 * Ø§Ù„ØµÙŠØº:
 *
 * /addlock link link link
 *   -> Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø© Ø§Ù„Ø­Ø§Ù„ÙŠØ© + ØªÙØ¹ÙŠÙ„ Ù…Ø¨Ø§Ø´Ø±
 *
 * /addlock UID UID UID
 *   -> Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø© Ø§Ù„Ø­Ø§Ù„ÙŠØ© + ØªÙØ¹ÙŠÙ„ Ù…Ø¨Ø§Ø´Ø±
 *
 * /addlock https://www.facebook.com/profile.php?id=UID
 *   -> Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø© Ø§Ù„Ø­Ø§Ù„ÙŠØ© + ØªÙØ¹ÙŠÙ„ Ù…Ø¨Ø§Ø´Ø±
 *
 * /addlock Group:GROUP_ID link link
 *   -> Ù…Ø¬Ù…ÙˆØ¹Ø© Ù…Ø­Ø¯Ø¯Ø© + ØªÙØ¹ÙŠÙ„ Ù…Ø¨Ø§Ø´Ø±
 *
 * /addlock Group:GROUP_ID
 *   -> ØªÙØ¹ÙŠÙ„ Ø¥Ø¹Ø¯Ø§Ø¯Ø§Øª Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø© Ø§Ù„Ù…Ø­ÙÙˆØ¸Ø©
 *
 * /addlock on
 * /addlock off
 * /addlock status
 * /addlock list
 * /addlock clear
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

const RETRY_MIN = 3000;
const RETRY_MAX = 30000;

fs.ensureDirSync(
  path.dirname(DATA_FILE)
);

/* ========================================================================= */
/* GLOBAL MEMORY                                                             */
/* ========================================================================= */

function readConfigFile() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      return {};
    }

    const raw = fs.readFileSync(
      DATA_FILE,
      "utf8"
    );

    if (!raw.trim()) {
      return {};
    }

    const parsed = JSON.parse(raw);

    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      return {};
    }

    return parsed;
  } catch (error) {
    global.log?.warn?.(
      "ADDLOCK",
      `ØªØ¹Ø°Ø± Ù‚Ø±Ø§Ø¡Ø© Ù…Ù„Ù AddLock: ${error.message}`
    );

    return {};
  }
}

/*
 * Ù†Ø­ØªÙØ¸ Ø¨Ø§Ù„Ø­Ø§Ù„Ø© ÙÙŠ global Ù„Ù…Ù†Ø¹ ÙÙ‚Ø¯Ø§Ù†Ù‡Ø§
 * Ø¹Ù†Ø¯ hot-reloadØŒ Ù„ÙƒÙ† JSON Ù‡Ùˆ Ø§Ù„Ø°Ø§ÙƒØ±Ø© Ø§Ù„Ø¯Ø§Ø¦Ù…Ø©.
 */
if (
  !global._addLockConfigV3 ||
  typeof global._addLockConfigV3 !== "object"
) {
  global._addLockConfigV3 =
    global._addLockConfig &&
    typeof global._addLockConfig === "object"
      ? global._addLockConfig
      : readConfigFile();
}

global._addLockConfig =
  global._addLockConfigV3;

if (!global._addLockRuntimeV3) {
  global._addLockRuntimeV3 = new Map();
}

global._addLockApiV3 =
  global._addLockApiV3 || null;

function loadConfig() {
  return global._addLockConfigV3;
}

function saveConfig(cfg) {
  global._addLockConfigV3 = cfg;
  global._addLockConfig = cfg;

  try {
    fs.writeFileSync(
      DATA_FILE,
      JSON.stringify(cfg, null, 2),
      "utf8"
    );
  } catch (error) {
    global.log?.warn?.(
      "ADDLOCK",
      `ÙØ´Ù„ Ø­ÙØ¸ AddLock: ${error.message}`
    );
  }
}

/* ========================================================================= */
/* HELPERS                                                                   */
/* ========================================================================= */

function normalizeUID(value) {
  if (
    value &&
    typeof value === "object"
  ) {
    value =
      value.id ||
      value.userID ||
      value.fbId ||
      value.uid ||
      "";
  }

  return String(value || "")
    .trim()
    .replace(/^["'<>\[\]()]+|["'<>\[\](),]+$/g, "");
}

function uniqueIDs(values) {
  return [
    ...new Set(
      (
        Array.isArray(values)
          ? values
          : []
      )
        .map(normalizeUID)
        .filter(Boolean)
    )
  ];
}

function errorText(error) {
  return String(
    error?.message ||
    error?.error ||
    error ||
    ""
  );
}

function runtimeFor(tid) {
  const key = String(tid);

  let state =
    global._addLockRuntimeV3.get(key);

  if (!state) {
    state = {
      running: false,
      timer: null,
      retryMs: RETRY_MIN,
      queue: 0,
      lastRun: 0
    };

    global._addLockRuntimeV3.set(
      key,
      state
    );
  }

  return state;
}

/* ========================================================================= */
/* CONFIG NORMALIZATION                                                       */
/* ========================================================================= */

function normalizeGroup(data) {
  if (
    !data ||
    typeof data !== "object"
  ) {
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

  /*
   * Ø§Ù„Ù†Ø³Ø®Ø© Ø§Ù„Ø¬Ø¯ÙŠØ¯Ø©.
   */
  if (
    Array.isArray(data.accounts)
  ) {
    accounts =
      uniqueIDs(data.accounts);
  }

  /*
   * ØªÙˆØ§ÙÙ‚ Ù…Ø¹ Ø§Ù„Ù†Ø³Ø® Ø§Ù„Ù‚Ø¯ÙŠÙ…Ø©.
   */
  if (
    !accounts.length &&
    Array.isArray(data.links)
  ) {
    accounts =
      uniqueIDs(data.links);
  }

  data.accounts = accounts;

  /*
   * Ù†Ø¨Ù‚ÙŠ links Ù„Ù„ØªÙˆØ§ÙÙ‚ Ù…Ø¹ Ø§Ù„Ù†Ø³Ø® Ø§Ù„Ø³Ø§Ø¨Ù‚Ø©.
   */
  data.links =
    accounts.slice();

  data.enabled =
    Boolean(data.enabled);

  // pending Ø§Ù„Ù‚Ø¯ÙŠÙ… Ù„Ù… ÙŠØ¹Ø¯ ÙŠÙØ³ØªØ®Ø¯Ù…Ø› Ø§Ù„Ø£Ø­Ø¯Ø§Ø« ØªÙØ¯Ø§Ø± ÙÙŠ Ø°Ø§ÙƒØ±Ø© Ø§Ù„ØªØ´ØºÙŠÙ„ ÙÙ‚Ø·.
  data.pending = 0;

  data.lastEventAt =
    Number(data.lastEventAt) || 0;

  data.lastSuccessAt =
    Number(data.lastSuccessAt) || 0;

  data.retryAt =
    Number(data.retryAt) || 0;

  return data;
}

function normalizeAllConfig() {
  const cfg = loadConfig();

  let changed = false;

  for (
    const tid of Object.keys(cfg)
  ) {
    const before =
      JSON.stringify(cfg[tid]);

    cfg[tid] =
      normalizeGroup(cfg[tid]);

    const after =
      JSON.stringify(cfg[tid]);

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
  const botConfig =
    global.GoatBot?.config || {};

  const sid =
    String(id || "");

  return [
    botConfig.ownerID,
    ...(botConfig.superAdminBot || []),
    ...(botConfig.adminBot || [])
  ]
    .filter(Boolean)
    .map(String)
    .includes(sid);
}

/* ========================================================================= */
/* FACEBOOK URL -> UID                                                       */
/* ========================================================================= */

function extractUID(raw) {
  /*
   * ØªÙ†Ø¸ÙŠÙ Ø¨Ø³ÙŠØ· Ù„Ù„Ù…Ø¯Ø®Ù„.
   */
  const s =
    String(raw || "")
      .trim()
      .replace(/^["'<>\[\]()]+|["'<>\[\](),]+$/g, "");

  /*
   * UID Ù…Ø¨Ø§Ø´Ø±.
   *
   * Ù…Ù‡Ù…:
   * Ù„Ø§ Ù†Ø¹ØªØ¨Ø±Ù‡ Group ID Ù‡Ù†Ø§.
   * ØªØ­Ø¯ÙŠØ¯ Group ID ÙŠØªÙ… ÙÙ‚Ø· Ø¨ÙˆØ§Ø³Ø·Ø© Group:
   */
  if (
    /^\d{8,20}$/.test(s)
  ) {
    return s;
  }

  /*
   * profile.php?id=615...
   *
   * Ù‡Ø°Ù‡ Ù‡ÙŠ Ø§Ù„Ø­Ø§Ù„Ø© Ø§Ù„ØªÙŠ Ø·Ù„Ø¨ØªÙ‡Ø§ ØªØ­Ø¯ÙŠØ¯Ù‹Ø§.
   */
  const profile =
    s.match(
      /(?:https?:\/\/)?(?:www\.)?facebook\.com\/profile\.php\?[^#]*?(?:^|&)id=(\d{8,20})(?:&|#|$)/i
    );

  if (profile?.[1]) {
    return profile[1];
  }

  /*
   * ÙÙŠ Ø¨Ø¹Ø¶ Ø§Ù„Ø±ÙˆØ§Ø¨Ø· ÙŠØ£ØªÙŠ ?id= Ù…Ø¨Ø§Ø´Ø±Ø©
   * Ø¨Ø¯ÙˆÙ† Ø§Ù„Ø§Ø¹ØªÙ…Ø§Ø¯ Ø¹Ù„Ù‰ Ø´ÙƒÙ„ profile.php.
   */
  const queryID =
    s.match(
      /[?&]id=(\d{8,20})(?:[&#]|$)/i
    );

  if (queryID?.[1]) {
    return queryID[1];
  }

  /*
   * facebook.com/123456789
   */
  const numericPath =
    s.match(
      /(?:https?:\/\/)?(?:www\.)?facebook\.com\/(\d{8,20})(?:[/?#]|$)/i
    );

  if (numericPath?.[1]) {
    return numericPath[1];
  }

  return null;
}

async function resolveFacebookUID(raw) {
  const direct =
    extractUID(raw);

  if (direct) {
    return direct;
  }

  let input =
    String(raw || "")
      .trim()
      .replace(/^["'<>\[\]()]+|["'<>\[\](),]+$/g, "");

  /*
   * Ø¥Ø°Ø§ ÙƒØ§Ù† @username ÙÙ‚Ø·.
   */
  if (
    /^@?[a-zA-Z0-9._-]+$/.test(input)
  ) {
    input =
      `https://www.facebook.com/${input.replace(/^@/, "")}`;
  }

  const match =
    input.match(
      /(?:https?:\/\/)?(?:www\.)?facebook\.com\/([^/?#]+)/i
    );

  if (!match) {
    return null;
  }

  const username =
    match[1]
      .replace(/^@/, "")
      .trim();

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
    ].includes(
      username.toLowerCase()
    )
  ) {
    return null;
  }

  try {
    const response =
      await axios.get(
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

    const html =
      String(
        response.data || ""
      );

    const patterns = [
      /"userID"\s*:\s*"(\d+)"/i,
      /"USER_ID"\s*:\s*"(\d+)"/i,
      /"profile_id"\s*:\s*"(\d+)"/i,
      /"entity_id"\s*:\s*"(\d+)"/i,
      /"entity_id"\s*:\s*(\d+)/i
    ];

    for (
      const pattern of patterns
    ) {
      const found =
        html.match(pattern);

      if (
        found?.[1]
      ) {
        return found[1];
      }
    }
  } catch (error) {
    global.log?.warn?.(
      "ADDLOCK",
      `ØªØ¹Ø°Ø± Ø­Ù„ Ø§Ù„Ø±Ø§Ø¨Ø· ${input}: ${error.message}`
    );
  }

  return null;
}

/* ========================================================================= */
/* API: ADD USER                                                             */
/* ========================================================================= */

function addUserToGroup(
  api,
  uid,
  tid
) {
  return new Promise(
    (resolve, reject) => {
      if (
        typeof api?.addUserToGroup !==
        "function"
      ) {
        reject(
          new Error(
            "addUserToGroup ØºÙŠØ± Ù…Ø¯Ø¹ÙˆÙ…"
          )
        );
        return;
      }

      let finished = false;

      const timer =
        setTimeout(() => {
          if (finished) return;

          finished = true;

          reject(
            new Error(
              `addUserToGroup timeout Ø¨Ø¹Ø¯ ${ADD_TIMEOUT / 1000} Ø«Ø§Ù†ÙŠØ©`
            )
          );
        }, ADD_TIMEOUT);

      const done = error => {
        if (finished) return;

        finished = true;

        clearTimeout(timer);

        if (error) {
          reject(error);
        } else {
          resolve();
        }
      };

      try {
        api.addUserToGroup(
          String(uid),
          String(tid),
          done
        );
      } catch (error) {
        done(error);
      }
    }
  );
}

/* ========================================================================= */
/* API: THREAD INFO                                                          */
/* ========================================================================= */

function getThreadInfo(
  api,
  tid
) {
  return new Promise(
    (resolve, reject) => {
      if (
        typeof api?.getThreadInfo !==
        "function"
      ) {
        reject(
          new Error(
            "getThreadInfo ØºÙŠØ± Ù…Ø¯Ø¹ÙˆÙ…"
          )
        );
        return;
      }

      let finished = false;

      const timer =
        setTimeout(() => {
          if (finished) return;

          finished = true;

          reject(
            new Error(
              `getThreadInfo timeout Ø¨Ø¹Ø¯ ${INFO_TIMEOUT / 1000} Ø«Ø§Ù†ÙŠØ©`
            )
          );
        }, INFO_TIMEOUT);

      const done =
        (error, info) => {
          if (finished) return;

          finished = true;

          clearTimeout(timer);

          if (error) {
            reject(error);
          } else {
            resolve(info || {});
          }
        };

      try {
        api.getThreadInfo(
          String(tid),
          done
        );
      } catch (error) {
        done(error);
      }
    }
  );
}

/* ========================================================================= */
/* MEMBERS                                                                   */
/* ========================================================================= */

function getParticipantIDs(info) {
  const list =
    info?.participantIDs ||
    info?.participantIds ||
    info?.participants;

  if (!Array.isArray(list)) {
    throw new Error(
      "Messenger Ù„Ù… ÙŠØ±Ø¬Ø¹ Ù‚Ø§Ø¦Ù…Ø© Ø£Ø¹Ø¶Ø§Ø¡ ØµØ§Ù„Ø­Ø©"
    );
  }

  return uniqueIDs(list);
}

async function isMemberConfirmed(
  api,
  tid,
  uid
) {
  try {
    const info =
      await getThreadInfo(
        api,
        tid
      );

    const members =
      new Set(
        getParticipantIDs(info)
      );

    return members.has(
      String(uid)
    );
  } catch (_) {
    return false;
  }
}

/* ========================================================================= */
/* ERRORS                                                                    */
/* ========================================================================= */

function isAlreadyMember(error) {
  return /already|already\s+(in|a)\s+group|exists|member|participant|Ù…ÙˆØ¬ÙˆØ¯|Ù…Ø¶Ø§Ù|Ø¹Ø¶Ùˆ/i.test(
    errorText(error)
  );
}

function isGroupFull(error) {
  return /full|maximum|limit|too many|capacity|member.?limit|Ù…Ù…ØªÙ„|Ø§Ù„Ø­Ø¯/i.test(
    errorText(error)
  );
}

/* ========================================================================= */
/* ACCOUNT MEMORY                                                            */
/* ========================================================================= */

function removeConfirmedAccount(
  tid,
  uid
) {
  const cfg = loadConfig();
  const key = String(tid);
  const data = cfg[key];

  if (!data) {
    return false;
  }

  const target =
    String(uid);

  const before =
    uniqueIDs(data.accounts);

  const after =
    before.filter(
      id =>
        String(id) !== target
    );

  if (
    before.length === after.length
  ) {
    return false;
  }

  /*
   * Ø§Ù„Ø­Ø°Ù Ù‡Ù†Ø§ ÙÙ‚Ø· Ø¨Ø¹Ø¯ Ø§Ù„ØªØ£ÙƒÙŠØ¯.
   */
  data.accounts = after;
  data.links = after.slice();

  saveConfig(cfg);

  return true;
}

function rotateFailedAccount(
  tid,
  uid
) {
  const cfg = loadConfig();
  const key = String(tid);
  const data = cfg[key];

  if (!data) return;

  const target =
    String(uid);

  const list =
    uniqueIDs(data.accounts);

  const rest =
    list.filter(
      id =>
        String(id) !== target
    );

  /*
   * Ø§Ù„Ø­Ø³Ø§Ø¨ Ø§Ù„ÙØ§Ø´Ù„ Ù„Ø§ ÙŠÙØ­Ø°Ù.
   * ÙÙ‚Ø· ÙŠÙ†ØªÙ‚Ù„ Ù„Ù„Ù†Ù‡Ø§ÙŠØ©.
   */
  if (
    rest.length !== list.length
  ) {
    rest.push(target);
  }

  data.accounts = rest;
  data.links = rest.slice();

  saveConfig(cfg);
}

/* ========================================================================= */
/* EVENT QUEUE                                                               */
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

/* ========================================================================= */
/* ACCOUNT ATTEMPT                                                           */
/* ========================================================================= */


async function attemptAccount(
  api,
  tid,
  uid
) {
  const key =
    String(tid);

  const candidate =
    String(uid);

  try {
    global.log?.info?.(
      "ADDLOCK",
      `âš¡ Ù…Ø­Ø§ÙˆÙ„Ø© Ø¥Ø¶Ø§ÙØ© ${candidate} Ø¥Ù„Ù‰ ${key}`
    );

    /*
     * Ø§Ù„Ø¥Ø¶Ø§ÙØ© Ù…Ø¨Ø§Ø´Ø±Ø©.
     */
    await addUserToGroup(
      api,
      candidate,
      key
    );

    /*
     * ØªØ£ÙƒÙŠØ¯ Ø§Ù„Ø¥Ø¶Ø§ÙØ©.
     */
    const confirmed =
      await isMemberConfirmed(
        api,
        key,
        candidate
      );

    if (confirmed) {
      removeConfirmedAccount(
        key,
        candidate
      );

      const cfg =
        loadConfig();

      if (cfg[key]) {
        cfg[key].lastSuccessAt =
          Date.now();

        cfg[key].retryAt = 0;
      }

      saveConfig(cfg);

      global.log?.info?.(
        "ADDLOCK",
        `âœ… ØªÙ…Øª Ø¥Ø¶Ø§ÙØ© ${candidate} ÙˆØªØ£ÙƒÙŠØ¯ ÙˆØ¬ÙˆØ¯Ù‡ ÙÙŠ ${key}`
      );

      return {
        status: "success",
        uid: candidate
      };
    }

    /*
     * Ù„Ø§ Ù†Ø­Ø°Ù Ø§Ù„Ø­Ø³Ø§Ø¨.
     */
    global.log?.warn?.(
      "ADDLOCK",
      `âš ï¸ ØªÙ…Øª Ù…Ø­Ø§ÙˆÙ„Ø© Ø¥Ø¶Ø§ÙØ© ${candidate} Ù„ÙƒÙ† Ù„Ù… ÙŠØªÙ… ØªØ£ÙƒÙŠØ¯ Ø§Ù„Ø¹Ø¶ÙˆÙŠØ©`
    );

    return {
      status: "uncertain",
      uid: candidate
    };

  } catch (error) {

    /*
     * Ù‚Ø¯ ÙŠÙƒÙˆÙ† Ø§Ù„Ø­Ø³Ø§Ø¨ Ù…ÙˆØ¬ÙˆØ¯Ù‹Ø§ Ù…Ø³Ø¨Ù‚Ù‹Ø§.
     */
    if (isAlreadyMember(error)) {
      const confirmed =
        await isMemberConfirmed(
          api,
          key,
          candidate
        );

      if (confirmed) {
        removeConfirmedAccount(
          key,
          candidate
        );

        global.log?.info?.(
          "ADDLOCK",
          `â„¹ï¸ ${candidate} Ù…ÙˆØ¬ÙˆØ¯ Ø¨Ø§Ù„ÙØ¹Ù„ ÙˆØªÙ… ØªØ£ÙƒÙŠØ¯Ù‡`
        );

        return {
          status: "success-existing",
          uid: candidate
        };
      }

      return {
        status: "uncertain",
        uid: candidate
      };
    }

    if (isGroupFull(error)) {
      global.log?.info?.(
        "ADDLOCK",
        `â›” Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø© ${key} Ù…Ù…ØªÙ„Ø¦Ø©`
      );

      return {
        status: "full",
        uid: candidate
      };
    }

    /*
     * Ø§Ù„Ø­Ø³Ø§Ø¨ ÙŠØ¨Ù‚Ù‰ Ù…Ø­ÙÙˆØ¸Ù‹Ø§.
     */
    global.log?.warn?.(
      "ADDLOCK",
      `âŒ ÙØ´Ù„ Ø¥Ø¶Ø§ÙØ© ${candidate}: ${errorText(error)}`
    );

    return {
      status: "failed",
      uid: candidate,
      error
    };
  }
}

/* ========================================================================= */
/* WORKER                                                                    */
/* ========================================================================= */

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
        global.log?.warn?.(
          "ADDLOCK",
          `âš ï¸ Ù„Ø§ ØªÙˆØ¬Ø¯ Ø­Ø³Ø§Ø¨Ø§Øª ÙÙŠ Ù‚Ø§Ø¦Ù…Ø© ${key}`
        );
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
          break;
        }

        if (result.status === "failed") {
          rotateFailedAccount(key, candidate);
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
    global.log?.warn?.(
      "ADDLOCK",
      `Worker error ${key}: ${errorText(error)}`
    );
    scheduleRetry(api, key);
  } finally {
    state.running = false;
  }
}

/* ========================================================================= */
/* RETRY                                                                     */
/* ========================================================================= */

function scheduleRetry(api, tid) {
  const key = String(tid);
  const state = runtimeFor(key);

  if (state.timer || state.queue <= 0) return;

  const cfg = loadConfig();
  const data = cfg[key];

  if (!data?.enabled) return;

  const wait = Math.max(
    RETRY_MIN,
    Math.min(RETRY_MAX, state.retryMs || RETRY_MIN)
  );

  state.retryMs = Math.min(RETRY_MAX, wait * 2);

  state.timer = setTimeout(() => {
    state.timer = null;
    runWorker(api, key).catch(() => scheduleRetry(api, key));
  }, wait);
}

/* ========================================================================= */
/* STARTUP                                                                    */
/* ========================================================================= */

function startRuntime(api) {
  global._addLockApiV3 = api || global._addLockApiV3;
}

/* ========================================================================= */
/* COMMAND PARSER                                                            */
/* ========================================================================= */

/*
 * Ø§Ù„Ù‚Ø§Ø¹Ø¯Ø© Ø§Ù„Ù…Ù‡Ù…Ø©:
 *
 * Ø§Ù„Ø£Ø±Ù‚Ø§Ù… Ø§Ù„Ø¹Ø§Ø¯ÙŠØ© = UID Ù„Ù„Ø­Ø³Ø§Ø¨.
 *
 * Group:123 = Group ID.
 *
 * Ù„Ø°Ù„Ùƒ:
 *
 * /addlock 123456789 UID
 *
 * Ù„Ø§ ÙŠÙ…ÙƒÙ† Ø£Ù† ÙŠØ®Ù„Ø· Ø¨ÙŠÙ† Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø© ÙˆØ§Ù„Ø­Ø³Ø§Ø¨.
 */
function parseCommand(
  args,
  currentTid
) {
  const first =
    String(args[0] || "")
      .trim();

  /*
   * Group:123
   */
  const explicit =
    first.match(
      /^(?:group|groupid|g)\s*:\s*(\d{8,30})$/i
    );

  if (explicit) {
    return {
      targetTid: explicit[1],
      values: args.slice(1),
      activateOnly:
        args.length === 1
    };
  }

  /*
   * Group 123 UID UID
   */
  if (
    /^(?:group|groupid|g)$/i.test(first) &&
    /^\d{8,30}$/.test(
      String(args[1] || "")
    )
  ) {
    return {
      targetTid:
        String(args[1]),
      values:
        args.slice(2),
      activateOnly:
        args.length === 2
    };
  }

  /*
   * ÙƒÙ„ Ø´ÙŠØ¡ Ø¢Ø®Ø± = Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø© Ø§Ù„Ø­Ø§Ù„ÙŠØ©.
   *
   * Ù‡Ø°Ø§ ÙŠØ­Ù„ Ù…Ø´ÙƒÙ„Ø©:
   *
   * /addlock UID UID
   *
   * Ø¨Ø¯ÙˆÙ† Ø§Ù„Ø­Ø§Ø¬Ø© Ø¥Ù„Ù‰ ÙƒØªØ§Ø¨Ø© Group ID.
   */
  return {
    targetTid:
      String(currentTid),
    values:
      args.slice(),
    activateOnly: false
  };
}

/* ========================================================================= */
/* MODULE                                                                    */
/* ========================================================================= */

module.exports = {

  config: {
    name: "addlock",

    aliases: [
      "Ù‚ÙÙ„-Ø§Ù„Ø£Ø¹Ø¶Ø§Ø¡",
      "memberlock"
    ],

    version: "4.0",

    author: "DJAMEL",

    countDown: 5,

    role: 2,

    category: "management",

    description:
      "ØªØ¹ÙˆÙŠØ¶ ÙÙˆØ±ÙŠ Ø¹Ù†Ø¯ Ù…ØºØ§Ø¯Ø±Ø© Ø£Ùˆ Ø·Ø±Ø¯ Ø¹Ø¶Ùˆ Ø¨Ø§Ø³ØªØ®Ø¯Ø§Ù… Ù‚Ø§Ø¦Ù…Ø© Ø§Ù„Ø­Ø³Ø§Ø¨Ø§Øª",

    guide: {
      en:
        "{pn} UID/link UID/link ... â€” Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø© Ø§Ù„Ø­Ø§Ù„ÙŠØ©\n" +
        "{pn} Group:GROUP_ID UID/link ... â€” Ù…Ø¬Ù…ÙˆØ¹Ø© Ø£Ø®Ø±Ù‰\n" +
        "{pn} Group:GROUP_ID â€” ØªÙØ¹ÙŠÙ„ Ù…Ø¬Ù…ÙˆØ¹Ø© Ù…Ø­ÙÙˆØ¸Ø©\n" +
        "{pn} on â€” ØªÙØ¹ÙŠÙ„ Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø© Ø§Ù„Ø­Ø§Ù„ÙŠØ©\n" +
        "{pn} off â€” Ø¥ÙŠÙ‚Ø§Ù\n" +
        "{pn} status â€” Ø§Ù„Ø­Ø§Ù„Ø©\n" +
        "{pn} list â€” Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø§Øª\n" +
        "{pn} clear â€” Ù…Ø³Ø­"
    }
  },

  /* ======================================================================= */
  /* START                                                                    */
  /* ======================================================================= */

  onStart: async function ({
    api,
    event,
    args,
    message
  }) {

    startRuntime(api);
    normalizeAllConfig();

    if (
      !isBotAdmin(event.senderID)
    ) {
      return;
    }

    const currentTid =
      String(event.threadID || "");

    const cfg =
      loadConfig();

    const sub =
      String(args[0] || "")
        .toLowerCase();

    /* --------------------------------------------------------------------- */
    /* ON                                                                    */
    /* --------------------------------------------------------------------- */

    if (
      sub === "on" ||
      sub === "ØªÙØ¹ÙŠÙ„"
    ) {
      if (!cfg[currentTid]) {
        return message.reply(
          "âŒ Ù„Ø§ ØªÙˆØ¬Ø¯ Ø¥Ø¹Ø¯Ø§Ø¯Ø§Øª Ù„Ù‡Ø°Ù‡ Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø©."
        );
      }

      normalizeGroup(
        cfg[currentTid]
      );

      cfg[currentTid].enabled =
        true;

      saveConfig(cfg);

      return message.reply(
        "âœ… ØªÙ… ØªÙØ¹ÙŠÙ„ AddLock â€” Ø³ÙŠØ¹ÙˆØ¶ ÙÙ‚Ø· Ø¹Ù†Ø¯ Ù…ØºØ§Ø¯Ø±Ø©/Ø·Ø±Ø¯ Ø¹Ø¶Ùˆ."
      );
    }

    /* --------------------------------------------------------------------- */
    /* OFF                                                                   */
    /* --------------------------------------------------------------------- */

    if (
      sub === "off" ||
      sub === "Ø¥ÙŠÙ‚Ø§Ù"
    ) {
      if (cfg[currentTid]) {
        cfg[currentTid].enabled =
          false;

        saveConfig(cfg);
      }

      return message.reply(
        "ðŸ”“ ØªÙ… Ø¥ÙŠÙ‚Ø§Ù AddLock"
      );
    }

    /* --------------------------------------------------------------------- */
    /* STATUS                                                                */
    /* --------------------------------------------------------------------- */

    if (
      sub === "status" ||
      sub === "Ø­Ø§Ù„Ø©"
    ) {
      const data =
        cfg[currentTid];

      if (!data) {
        return message.reply(
          "â¹ AddLock ØºÙŠØ± Ù…Ø¬Ù‡Ø² Ù„Ù‡Ø°Ù‡ Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø©."
        );
      }

      normalizeGroup(data);

      return message.reply(
        "ðŸ”’ AddLock\n" +
        `Ø§Ù„Ø­Ø§Ù„Ø©: ${
          data.enabled
            ? "âœ… Ù…ÙØ¹Ù‘Ù„"
            : "â¹ Ù…ÙˆÙ‚ÙˆÙ"
        }\n` +
        `Ø§Ù„Ø­Ø³Ø§Ø¨Ø§Øª ÙÙŠ Ø§Ù„Ù‚Ø§Ø¦Ù…Ø©: ${data.accounts.length}\n` +
        `Ø¢Ø®Ø± Ø¥Ø¶Ø§ÙØ©: ${
          data.lastSuccessAt
            ? new Date(
                data.lastSuccessAt
              ).toLocaleString()
            : "Ù„Ø§ ÙŠÙˆØ¬Ø¯"
        }`
      );
    }

    /* --------------------------------------------------------------------- */
    /* LIST                                                                  */
    /* --------------------------------------------------------------------- */

    if (
      sub === "list" ||
      sub === "Ù‚Ø§Ø¦Ù…Ø©"
    ) {
      const entries =
        Object.entries(cfg);

      if (!entries.length) {
        return message.reply(
          "ðŸ“‹ Ù„Ø§ ØªÙˆØ¬Ø¯ Ù…Ø¬Ù…ÙˆØ¹Ø§Øª Ù…Ø­ÙÙˆØ¸Ø©."
        );
      }

      const lines = [
        "ðŸ“‹ AddLock"
      ];

      for (
        const [id, data] of entries
      ) {
        normalizeGroup(data);

        lines.push(
          `${data.enabled ? "âœ…" : "â¹"} ${id} | Ø­Ø³Ø§Ø¨Ø§Øª Ø§Ù„Ù‚Ø§Ø¦Ù…Ø©: ${data.accounts.length}`
        );
      }

      return message.reply(
        lines.join("\n")
      );
    }

    /* --------------------------------------------------------------------- */
    /* CLEAR                                                                 */
    /* --------------------------------------------------------------------- */

    if (
      sub === "clear" ||
      sub === "Ù…Ø³Ø­"
    ) {
      delete cfg[currentTid];

      const state =
        runtimeFor(currentTid);

      if (state.timer) {
        clearTimeout(state.timer);
        state.timer = null;
      }
      state.queue = 0;
      saveConfig(cfg);

      return message.reply(
        "âœ… ØªÙ… Ù…Ø³Ø­ AddLock Ù„Ù‡Ø°Ù‡ Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø©."
      );
    }

    /* --------------------------------------------------------------------- */
    /* SET / DIRECT ACTIVATE                                                 */
    /* --------------------------------------------------------------------- */

    const parsed =
      parseCommand(
        args,
        currentTid
      );

    const targetTid =
      String(parsed.targetTid);

    /*
     * /addlock Group:ID
     *
     * ØªÙØ¹ÙŠÙ„ Ù…Ø¬Ù…ÙˆØ¹Ø© Ù…Ø­ÙÙˆØ¸Ø©.
     */
    if (
      parsed.activateOnly
    ) {
      if (!cfg[targetTid]) {
        return message.reply(
          "âŒ Ù‡Ø°Ù‡ Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø© ØºÙŠØ± Ù…Ø¬Ù‡Ø²Ø© Ø¨Ø¹Ø¯."
        );
      }

      normalizeGroup(
        cfg[targetTid]
      );

      cfg[targetTid].enabled =
        true;

      saveConfig(cfg);

      return message.reply(
        `âœ… ØªÙ… ØªÙØ¹ÙŠÙ„ AddLock Ù„Ù„Ù…Ø¬Ù…ÙˆØ¹Ø© ${targetTid} â€” Ø§Ù„ØªØ¹ÙˆÙŠØ¶ Ø¹Ù†Ø¯ Ø§Ù„Ù…ØºØ§Ø¯Ø±Ø© ÙÙ‚Ø·.`
      );
    }

    const values =
      parsed.values;

    if (!values.length) {
      return message.reply(
        "âŒ Ø£Ø±Ø³Ù„ UID Ø£Ùˆ Ø±Ø§Ø¨Ø· Ø­Ø³Ø§Ø¨."
      );
    }

    /*
     * Ø­Ù„ Ø¬Ù…ÙŠØ¹ Ø§Ù„Ø­Ø³Ø§Ø¨Ø§Øª.
     */
    const resolved = [];
    const failed = [];

    for (
      const raw of values
    ) {
      const uid =
        await resolveFacebookUID(raw);

      if (uid) {
        resolved.push(uid);
      } else {
        failed.push(
          String(raw)
        );
      }
    }

    const clean =
      uniqueIDs(resolved);

    /*
     * Ù„Ø§ Ù†Ù„Ù…Ø³ Ø§Ù„Ù‚Ø§Ø¦Ù…Ø© Ø§Ù„Ù‚Ø¯ÙŠÙ…Ø©
     * Ø¥Ø°Ø§ ÙØ´Ù„Øª Ø§Ù„Ø±ÙˆØ§Ø¨Ø· Ø§Ù„Ø¬Ø¯ÙŠØ¯Ø©.
     */
    if (!clean.length) {
      return message.reply(
        "âŒ Ù„Ù… ÙŠØªÙ… Ø§Ù„Ø¹Ø«ÙˆØ± Ø¹Ù„Ù‰ UID ØµØ§Ù„Ø­.\n" +
        "Ù…Ø«Ø§Ù„:\n" +
        "/addlock https://www.facebook.com/profile.php?id=61590418749973"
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

    normalizeGroup(
      cfg[targetTid]
    );

    /*
     * Ø¥Ø¶Ø§ÙØ© Ø§Ù„Ø­Ø³Ø§Ø¨Ø§Øª Ø§Ù„Ø¬Ø¯ÙŠØ¯Ø© Ø¥Ù„Ù‰ Ø§Ù„Ø°Ø§ÙƒØ±Ø©.
     *
     * Ù„Ø§ Ù†Ù…Ø³Ø­ Ø§Ù„Ø­Ø³Ø§Ø¨Ø§Øª Ø§Ù„Ù‚Ø¯ÙŠÙ…Ø©.
     */
    cfg[targetTid].accounts =
      uniqueIDs([
        ...cfg[targetTid].accounts,
        ...clean
      ]);

    cfg[targetTid].links =
      cfg[targetTid].accounts.slice();

    /*
     * Ø§Ù„ØªÙØ¹ÙŠÙ„ Ù…Ø¨Ø§Ø´Ø±.
     */
    cfg[targetTid].enabled =
      true;

    saveConfig(cfg);

    let reply =
      "âœ… ØªÙ… ØªØ¬Ù‡ÙŠØ² ÙˆØªÙØ¹ÙŠÙ„ AddLock Ù…Ø¨Ø§Ø´Ø±Ø©\n" +
      `ðŸ“Œ Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø©: ${targetTid}\n` +
      `ðŸ‘¤ Ø§Ù„Ø­Ø³Ø§Ø¨Ø§Øª Ø§Ù„Ù…Ø­ÙÙˆØ¸Ø©: ${cfg[targetTid].accounts.length}`;

    if (failed.length) {
      reply +=
        `\nâš ï¸ ØªØ¹Ø°Ø± Ø­Ù„ ${failed.length} Ø±Ø§Ø¨Ø·ØŒ ÙˆÙ„Ù… ÙŠØªÙ… Ø­Ø°Ù Ø§Ù„Ø­Ø³Ø§Ø¨Ø§Øª Ø§Ù„Ù‚Ø¯ÙŠÙ…Ø©.`;
    }

    return message.reply(
      reply
    );
  },

  /* ======================================================================= */
  /* EVENT                                                                    */
  /* ======================================================================= */

  onEvent: async function ({
    api,
    event
  }) {

    startRuntime(api);

    const tid =
      String(
        event?.threadID || ""
      );

    if (!tid) {
      return;
    }

    const cfg =
      loadConfig();

    const data =
      cfg[tid];

    if (!data?.enabled) {
      return;
    }

    normalizeGroup(data);

    const type =
      String(
        event?.logMessageType ||
        event?.type ||
        ""
      );

    const isLeave =
      type === "log:unsubscribe" ||
      type === "log:thread-remove-members" ||
      (
        type === "event" &&
        (
          event?.logMessageType ===
            "log:unsubscribe" ||
          event?.logMessageType ===
            "log:thread-remove-members"
        )
      );

    if (!isLeave) {
      return;
    }

    const logData =
      event?.logMessageData || {};

    const left =
      normalizeUID(
        logData.leftParticipantFbId ||
        logData.removedParticipantFbId ||
        (
          Array.isArray(
            logData.removed_participants
          )
            ? logData.removed_participants[0]
            : null
        ) ||
        (
          Array.isArray(
            logData.participants
          )
            ? logData.participants[0]
            : null
        )
      );

    global.log?.info?.(
      "ADDLOCK",
      `ðŸšª Ù…ØºØ§Ø¯Ø±Ø© ${left || "Ø¹Ø¶Ùˆ"} Ù…Ù† ${tid}`
    );

    /*
     * ÙƒÙ„ Ø­Ø¯Ø« Ù…ØºØ§Ø¯Ø±Ø©/Ø·Ø±Ø¯ = Ø·Ù„Ø¨ ØªØ¹ÙˆÙŠØ¶ ÙˆØ§Ø­Ø¯.
     * Ù„Ø§ Ù†Ø®Ø²Ù†Ù‡ ÙÙŠ JSONØ› ÙŠØ¨Ù‚Ù‰ ÙÙŠ Ø°Ø§ÙƒØ±Ø© Ø§Ù„ØªØ´ØºÙŠÙ„ ÙÙ‚Ø·.
     */
    queueLeaveEvent(tid);

    /*
     * Ù†Ø¨Ø¯Ø£ ÙÙˆØ±Ù‹Ø§ØŒ ÙˆÙ„Ø§ Ù†Ù†ØªØ¸Ø± Watchdog Ø£Ùˆ Ù…Ø¤Ù‚ØªÙ‹Ø§.
     */
    runWorker(api, tid).catch(error => {
      global.log?.warn?.(
        "ADDLOCK",
        `Worker Ø¨Ø¹Ø¯ Ø§Ù„Ù…ØºØ§Ø¯Ø±Ø© ${tid}: ${errorText(error)}`
      );
      scheduleRetry(api, tid);
    });
  },

  /* ======================================================================= */
  /* MANUAL RECONCILE                                                        */
  /* ======================================================================= */

  reconcile: async function (
    api,
    tid
  ) {
    startRuntime(api);

    const key =
      String(tid);

    const cfg =
      loadConfig();

    if (!cfg[key]?.enabled) {
      return;
    }

    return runWorker(api, key);
  }
};─────────────────
    if (sub === "off" || sub === "إيقاف") {
      if (cfg[tid]) { cfg[tid].enabled = false; saveConfig(cfg); }
      return message.reply(
        "╔══════════════════════════════╗\n" +
        "║  🔓 تم إيقاف AddLock         ║\n" +
        "╚══════════════════════════════╝"
      );
    }

    // ── /addlock status ───────────────────────────────────────────────────
    if (sub === "status" || sub === "حالة") {
      const data  = cfg[tid];
      const state = data?.enabled ? "✅ مفعّل" : "⏹ موقوف";
      const count = data?.links?.length || 0;
      return message.reply(
        "╔══════════════════════════════╗\n" +
        "║  🔒 AddLock — الحالة         ║\n" +
        "╠══════════════════════════════╣\n" +
        `║  الحالة : ${state.padEnd(18)}║\n` +
        `║  الروابط: ${String(count).padEnd(18)}║\n` +
        (count
          ? data.links.map((l, i) => `║  ${i + 1}. ${String(l).slice(0, 26)}\n`).join("")
          : "║  لا توجد روابط مضبوطة      ║\n") +
        "╚══════════════════════════════╝"
      );
    }

    // ── /addlock clear ────────────────────────────────────────────────────
    if (sub === "clear" || sub === "مسح") {
      delete cfg[tid];
      saveConfig(cfg);
      return message.reply("✅ تم مسح إعدادات AddLock لهذه المجموعة.");
    }

    // ── /addlock list ─────────────────────────────────────────────────────
    if (sub === "list" || sub === "قائمة") {
      const entries = Object.entries(cfg);
      if (!entries.length)
        return message.reply("📋 لا توجد مجموعات مضبوطة في AddLock.");
      const lines = [
        "╔══════════════════════════════╗",
        "║  📋 AddLock — المجموعات      ║",
        "╠══════════════════════════════╣",
      ];
      for (const [id, data] of entries) {
        lines.push(`║  ${(data?.enabled ? "✅" : "⏹")} ID: ${id}`);
        lines.push(`║     روابط: ${data?.links?.length || 0}`);
      }
      lines.push("╚══════════════════════════════╝");
      return message.reply(lines.join("\n"));
    }

    // ── /addlock [groupId] [link1] [link2] ... ────────────────────────────
    // المعامل الأول إما ID المجموعة أو رابط أول
    let targetTid = tid;
    let linkArgs  = args.slice(1);

    // الرقم الوحيد يمكن أن يكون UID لحساب في المجموعة الحالية.
    // نعتبر الرقم Group ID فقط إذا تبعه رابط/UID آخر.
    if (/^\d{10,20}$/.test(args[0] || "") && args.length >= 2) {
      targetTid = args[0];
      linkArgs  = args.slice(1);
    } else if (args[0]) {
      // كل المعاملات روابط للمجموعة الحالية
      linkArgs = args;
    }

    if (!linkArgs.length) {
      return message.reply(
        "╔══════════════════════════════════════╗\n" +
        "║  🔒 AddLock — تعليمات الاستخدام      ║\n" +
        "╠══════════════════════════════════════╣\n" +
        "║  ضبط روابط:                          ║\n" +
        "║  /addlock [id] [رابط1] [رابط2]       ║\n" +
        "║  أو في الغروب الحالي:               ║\n" +
        "║  /addlock [رابط1] [رابط2]            ║\n" +
        "╠══════════════════════════════════════╣\n" +
        "║  /addlock on     — تفعيل             ║\n" +
        "║  /addlock off    — إيقاف             ║\n" +
        "║  /addlock status — الحالة            ║\n" +
        "║  /addlock list   — كل المجموعات     ║\n" +
        "╚══════════════════════════════════════╝"
      );
    }

    message.react("⏳", event.messageID);

    // معالجة الروابط
    const resolvedLinks = [];
    const failedLinks   = [];

    for (const raw of linkArgs) {
      const uid = await resolveUsername(raw);
      if (uid) resolvedLinks.push({ raw, uid });
      else     failedLinks.push(raw);
    }

    if (!resolvedLinks.length) {
      message.react("❌", event.messageID);
      return message.reply(
        "❌ لم يتم حل أي رابط إلى UID.\n" +
        "تأكد من الروابط أو استخدم UID مباشرة (أرقام فقط)."
      );
    }

    if (!cfg[targetTid]) cfg[targetTid] = { enabled: false, links: [], index: 0 };
    cfg[targetTid].links = resolvedLinks.map(l => l.uid);
    cfg[targetTid].index = 0;
    saveConfig(cfg);

    message.react("✅", event.messageID);
    const lines = [
      "╔══════════════════════════════╗",
      "║  ✅ تم ضبط AddLock           ║",
      "╠══════════════════════════════╣",
      `║  المجموعة : ${targetTid.slice(0, 17)}`,
      `║  الحسابات : ${resolvedLinks.length}`,
    ];
    resolvedLinks.forEach((l, i) =>
      lines.push(`║  ${i + 1}. UID: ${l.uid.slice(0, 18)}`)
    );
    if (failedLinks.length)
      lines.push(`║  ⚠️ لم يُحل: ${failedLinks.length} رابط`);
    lines.push("╠══════════════════════════════╣");
    lines.push("║  استخدم /addlock on للتفعيل ║");
    lines.push("╚══════════════════════════════╝");
    return message.reply(lines.join("\n"));
  },

  // ── مراقبة الدخول/الخروج وإضافة حساب بديل فور توفر مكان ───────────────────
  onEvent: async function ({ api, event }) {
    const tid = String(event?.threadID || "");
    if (!tid) return;

    const cfg = loadConfig();
    const data = cfg[tid];
    if (!data?.enabled || !data?.links?.length) return;

    if (isJoinEvent(event)) {
      const joined = getAddedUIDs(event);
      if (joined.size && removeWaitingAccounts(cfg, tid, joined)) saveConfig(cfg);
      return;
    }

    if (!isLeaveEvent(event)) return;

    const leftUID = getLeftUID(event);
    if (leftUID) {
      global.log?.info?.("ADDLOCK", `رصد خروج UID ${leftUID} من المجموعة ${tid}`);
    }
    // لا يوجد تأخير مقصود؛ القفل المشترك يمنع التكرار عند خروج عدة أعضاء معاً.
    await reconcileAddLock(api, tid);
  },
};
