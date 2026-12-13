export const APPS_SCRIPT_ANALYTICS_CODE = `/**
 * Buddy Heal Jai — Anonymous Analytics Google Apps Script Receiver
 * ใช้ Google Sheets เพียงไฟล์เดียวบน Google Drive (5 ชีตย่อย ไม่เก็บข้อมูลส่วนบุคคล PII)
 * ชีตย่อย:
 * 1. Visitor_Stats   : จำนวนผู้เข้าชม วันที่ เวลา และจำนวนครั้งที่เข้าใช้งาน
 * 2. User_Stats      : จำนวนผู้ใช้งานไม่ซ้ำ (Unique) และผู้กลับมาใช้งาน (Returning) ด้วยรหัสสุ่มไม่ระบุตัวตน
 * 3. Activity_Stats  : สถิติการทำกิจกรรมและภารกิจ 21 วัน
 * 4. Game_Stats      : จำนวนครั้งที่เล่นเกมแต่ละประเภท
 * 5. Daily_Summary   : สถิติรายวัน รายสัปดาห์ และรายเดือน
 *
 * วิธีติดตั้ง:
 * 1. สร้าง Google Sheets ไฟล์ใหม่ 1 ไฟล์บน Google Drive (หรือเปิดไฟล์กลางที่มีอยู่)
 * 2. เมนู "ส่วนขยาย (Extensions)" > "Apps Script"
 * 3. ลบโค้ดเดิมทั้งหมด วางโค้ดนี้ลงไป แล้วกดบันทึก (Ctrl+S)
 * 4. กด "การทำให้ใช้งานได้ (Deploy)" > "การทำให้ใช้งานได้รายการใหม่ (New deployment)"
 *    - เลือกประเภท: เว็บแอป (Web app)
 *    - ดำเนินการในฐานะ (Execute as): ฉัน (Me)
 *    - ผู้ที่มีสิทธิ์เข้าถึง (Who has access): ทุกคน (Anyone)
 * 5. กด Deploy > อนุญาตสิทธิ์ (Authorize) > คัดลอก "URL เว็บแอป" (.../exec) ไปวางในหน้า Admin Dashboard
 */

var TAB_VISITOR = 'Visitor_Stats';
var TAB_USER = 'User_Stats';
var TAB_ACTIVITY = 'Activity_Stats';
var TAB_GAME = 'Game_Stats';
var TAB_SUMMARY = 'Daily_Summary';

var VISITOR_HEADERS = [
  'Timestamp_ISO',
  'Date_Key',
  'Time_TH',
  'Event_Type',
  'Page_Path',
  'Device_Type',
  'Browser_Type',
  'Total_Visits_Cumulative'
];

var USER_HEADERS = [
  'Anon_Visitor_ID',
  'First_Seen_Date',
  'Last_Seen_Date',
  'Last_Seen_Week',
  'Last_Seen_Month',
  'Visit_Count',
  'User_Type',
  'Last_Device'
];

var ACTIVITY_HEADERS = [
  'Date_Key',
  'Activity_Category',
  'Activity_Name',
  'Event_Count',
  'Last_Updated'
];

var GAME_HEADERS = [
  'Game_Key',
  'Game_Name',
  'Category',
  'Play_Count',
  'Last_Played_Date',
  'Last_Updated'
];

var SUMMARY_HEADERS = [
  'Period_Type',
  'Period_Key',
  'Total_Visits',
  'Unique_Visitors',
  'New_Users',
  'Returning_Users',
  'Activities_Count',
  'Challenge_21_Completions',
  'Games_Played',
  'Updated_At'
];

function doGet(e) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureAllSheets(ss);
    var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : 'status';

    if (action === 'dashboard') {
      return jsonOut(buildDashboardPayload(ss));
    }

    return jsonOut({
      ok: true,
      status: 'ready',
      spreadsheetUrl: ss.getUrl(),
      spreadsheetId: ss.getId(),
      title: ss.getName(),
      sheetNames: [TAB_VISITOR, TAB_USER, TAB_ACTIVITY, TAB_GAME, TAB_SUMMARY]
    });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureAllSheets(ss);

    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var payload = JSON.parse(raw);
    var action = String(payload.action || 'track');

    if (action === 'ping') {
      return jsonOut({
        ok: true,
        status: 'connected',
        spreadsheetUrl: ss.getUrl(),
        spreadsheetId: ss.getId(),
        title: ss.getName(),
        sheetNames: [TAB_VISITOR, TAB_USER, TAB_ACTIVITY, TAB_GAME, TAB_SUMMARY]
      });
    }

    if (action === 'sync_batch') {
      var batch = Array.isArray(payload.events) ? payload.events : [];
      var processed = 0;
      for (var bi = 0; bi < batch.length; bi++) {
        if (batch[bi] && recordSingleAnalyticsEvent(ss, batch[bi])) {
          processed++;
        }
      }
      return jsonOut({
        ok: true,
        processed: processed,
        spreadsheetUrl: ss.getUrl(),
        spreadsheetId: ss.getId(),
        title: ss.getName()
      });
    }

    if (action !== 'track') {
      return jsonOut({ ok: false, error: 'Unsupported action' });
    }

    var recorded = recordSingleAnalyticsEvent(ss, payload);
    if (!recorded) {
      return jsonOut({ ok: false, error: 'Invalid eventType' });
    }

    return jsonOut({
      ok: true,
      spreadsheetUrl: ss.getUrl(),
      spreadsheetId: ss.getId(),
      title: ss.getName()
    });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

function recordSingleAnalyticsEvent(ss, payload) {
  var now = new Date();
  var tz = 'Asia/Bangkok';
  var dateKey = sanitizeStr(payload.dateKey || Utilities.formatDate(now, tz, 'yyyy-MM-dd'), 16);
  var weekKey = sanitizeStr(payload.weekKey || getIsoWeekKey(now, tz), 16);
  var monthKey = sanitizeStr(payload.monthKey || Utilities.formatDate(now, tz, 'yyyy-MM'), 12);
  var timeTh = sanitizeStr(payload.timeTh || Utilities.formatDate(now, tz, 'HH:mm:ss'), 16);
  var nowStr = dateKey + ' ' + timeTh;

  var eventType = sanitizeStr(payload.eventType, 32);
  var anonId = sanitizeAnonId(payload.anonId);
  var pagePath = sanitizeStr(payload.pagePath || '/', 120);
  var deviceType = sanitizeStr(payload.deviceType || 'Unknown', 40);
  var browserType = sanitizeStr(payload.browserType || 'Unknown', 40);

  if (eventType === 'visit') {
    var userRes = upsertUserStats(ss, anonId, dateKey, weekKey, monthKey, deviceType);
    appendVisitorLog(ss, now.toISOString(), dateKey, timeTh, 'page_visit', pagePath, deviceType, browserType);
    updateDailySummaryPeriod(ss, 'Daily', dateKey, 1, userRes.isNewDailyUnique ? 1 : 0, userRes.isNewUser ? 1 : 0, userRes.isReturningUser && userRes.isNewDailyUnique ? 1 : 0, 0, 0, 0, nowStr);
    updateDailySummaryPeriod(ss, 'Weekly', weekKey, 1, userRes.isNewWeeklyUnique ? 1 : 0, userRes.isNewUser ? 1 : 0, userRes.isReturningUser && userRes.isNewWeeklyUnique ? 1 : 0, 0, 0, 0, nowStr);
    updateDailySummaryPeriod(ss, 'Monthly', monthKey, 1, userRes.isNewMonthlyUnique ? 1 : 0, userRes.isNewUser ? 1 : 0, userRes.isReturningUser && userRes.isNewMonthlyUnique ? 1 : 0, 0, 0, 0, nowStr);
    return true;
  }

  if (eventType === 'activity') {
    var category = sanitizeStr(payload.activityCategory || 'general', 60);
    var activityName = sanitizeStr(payload.activityName || 'กิจกรรมดูแลใจ', 120);
    var is21Complete = category === 'challenge_21_complete' ? 1 : 0;
    var isNonWellness = category === 'page_view' || category === 'entry_mode';

    incrementActivityStats(ss, dateKey, category, activityName, nowStr);
    if (!isNonWellness) {
      updateDailySummaryPeriod(ss, 'Daily', dateKey, 0, 0, 0, 0, 1, is21Complete, 0, nowStr);
      updateDailySummaryPeriod(ss, 'Weekly', weekKey, 0, 0, 0, 0, 1, is21Complete, 0, nowStr);
      updateDailySummaryPeriod(ss, 'Monthly', monthKey, 0, 0, 0, 0, 1, is21Complete, 0, nowStr);
    }
    return true;
  }

  if (eventType === 'game') {
    var gameKey = sanitizeStr(payload.gameKey || 'unknown_game', 60);
    var gameName = sanitizeStr(payload.gameName || 'เกมผ่อนคลาย', 120);
    var gameCat = sanitizeStr(payload.gameCategory || 'Relaxing Game', 60);

    incrementGameStats(ss, gameKey, gameName, gameCat, dateKey, nowStr);
    updateDailySummaryPeriod(ss, 'Daily', dateKey, 0, 0, 0, 0, 0, 0, 1, nowStr);
    updateDailySummaryPeriod(ss, 'Weekly', weekKey, 0, 0, 0, 0, 0, 0, 1, nowStr);
    updateDailySummaryPeriod(ss, 'Monthly', monthKey, 0, 0, 0, 0, 0, 0, 1, nowStr);
    return true;
  }

  return false;
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function sanitizeStr(val, maxLen) {
  return String(val || '').replace(/[\\r\\n\\t]+/g, ' ').trim().slice(0, maxLen || 100);
}

function sanitizeAnonId(val) {
  var clean = String(val || '').replace(/[^a-zA-Z0-9_\\-]/g, '');
  if (!clean) clean = 'anon_' + Utilities.getUuid().slice(0, 12);
  return clean.slice(0, 64);
}

function getIsoWeekKey(date, tz) {
  var y = Number(Utilities.formatDate(date, tz, 'yyyy'));
  var m = Number(Utilities.formatDate(date, tz, 'MM')) - 1;
  var d = Number(Utilities.formatDate(date, tz, 'dd'));
  var utc = new Date(Date.UTC(y, m, d));
  var dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  var yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  var weekNo = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  return utc.getUTCFullYear() + '-W' + (weekNo < 10 ? '0' + weekNo : String(weekNo));
}

function ensureSheetWithHeaders(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    var r = sheet.getRange(1, 1, 1, headers.length);
    r.setBackground('#DCEFFD');
    r.setFontWeight('bold');
    r.setFontColor('#17233B');
  }
  return sheet;
}

function ensureAllSheets(ss) {
  ensureSheetWithHeaders(ss, TAB_VISITOR, VISITOR_HEADERS);
  ensureSheetWithHeaders(ss, TAB_USER, USER_HEADERS);
  ensureSheetWithHeaders(ss, TAB_ACTIVITY, ACTIVITY_HEADERS);
  ensureSheetWithHeaders(ss, TAB_GAME, GAME_HEADERS);
  ensureSheetWithHeaders(ss, TAB_SUMMARY, SUMMARY_HEADERS);

  var all = ss.getSheets();
  if (all.length > 5) {
    for (var i = 0; i < all.length; i++) {
      var n = all[i].getName();
      if ((n === 'Sheet1' || n === 'ชีต1') && all[i].getLastRow() === 0) {
        ss.deleteSheet(all[i]);
        break;
      }
    }
  }
}

function appendVisitorLog(ss, isoStr, dateKey, timeTh, eventType, pagePath, deviceType, browserType) {
  var sheet = ss.getSheetByName(TAB_VISITOR);
  var lastRow = sheet.getLastRow();
  var cumulative = Math.max(1, lastRow); // Row 1 is header, so row 2 = visit #1
  sheet.appendRow([isoStr, dateKey, timeTh, eventType, pagePath, deviceType, browserType, cumulative]);
}

function upsertUserStats(ss, anonId, dateKey, weekKey, monthKey, deviceType) {
  var sheet = ss.getSheetByName(TAB_USER);
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    sheet.appendRow([anonId, dateKey, dateKey, weekKey, monthKey, 1, 'New', deviceType]);
    return {
      isNewUser: true,
      isReturningUser: false,
      isNewDailyUnique: true,
      isNewWeeklyUnique: true,
      isNewMonthlyUnique: true
    };
  }

  var rows = sheet.getRange(2, 1, lastRow - 1, USER_HEADERS.length).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][0]) === anonId) {
      var firstSeen = String(rows[i][1] || dateKey);
      var prevDate = String(rows[i][2] || '');
      var prevWeek = String(rows[i][3] || '');
      var prevMonth = String(rows[i][4] || '');
      var count = Number(rows[i][5] || 0) + 1;
      var userType = firstSeen !== dateKey || count > 1 ? 'Returning' : 'New';

      sheet.getRange(i + 2, 3, 1, 6).setValues([[dateKey, weekKey, monthKey, count, userType, deviceType]]);
      return {
        isNewUser: false,
        isReturningUser: true,
        isNewDailyUnique: prevDate !== dateKey,
        isNewWeeklyUnique: prevWeek !== weekKey,
        isNewMonthlyUnique: prevMonth !== monthKey
      };
    }
  }

  sheet.appendRow([anonId, dateKey, dateKey, weekKey, monthKey, 1, 'New', deviceType]);
  return {
    isNewUser: true,
    isReturningUser: false,
    isNewDailyUnique: true,
    isNewWeeklyUnique: true,
    isNewMonthlyUnique: true
  };
}

function incrementActivityStats(ss, dateKey, category, activityName, nowStr) {
  var sheet = ss.getSheetByName(TAB_ACTIVITY);
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var rows = sheet.getRange(2, 1, lastRow - 1, ACTIVITY_HEADERS.length).getValues();
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i][0]) === dateKey && String(rows[i][1]) === category && String(rows[i][2]) === activityName) {
        var nextCount = Number(rows[i][3] || 0) + 1;
        sheet.getRange(i + 2, 4, 1, 2).setValues([[nextCount, nowStr]]);
        return;
      }
    }
  }
  sheet.appendRow([dateKey, category, activityName, 1, nowStr]);
}

function incrementGameStats(ss, gameKey, gameName, category, dateKey, nowStr) {
  var sheet = ss.getSheetByName(TAB_GAME);
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var rows = sheet.getRange(2, 1, lastRow - 1, GAME_HEADERS.length).getValues();
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i][0]) === gameKey) {
        var nextCount = Number(rows[i][3] || 0) + 1;
        sheet.getRange(i + 2, 2, 1, 5).setValues([[gameName, category, nextCount, dateKey, nowStr]]);
        return;
      }
    }
  }
  sheet.appendRow([gameKey, gameName, category, 1, dateKey, nowStr]);
}

function updateDailySummaryPeriod(
  ss,
  periodType,
  periodKey,
  dVisits,
  dUnique,
  dNew,
  dReturning,
  dActivities,
  d21Complete,
  dGames,
  nowStr
) {
  var sheet = ss.getSheetByName(TAB_SUMMARY);
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var rows = sheet.getRange(2, 1, lastRow - 1, SUMMARY_HEADERS.length).getValues();
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i][0]) === periodType && String(rows[i][1]) === periodKey) {
        var updated = [
          Number(rows[i][2] || 0) + dVisits,
          Number(rows[i][3] || 0) + dUnique,
          Number(rows[i][4] || 0) + dNew,
          Number(rows[i][5] || 0) + dReturning,
          Number(rows[i][6] || 0) + dActivities,
          Number(rows[i][7] || 0) + d21Complete,
          Number(rows[i][8] || 0) + dGames,
          nowStr
        ];
        sheet.getRange(i + 2, 3, 1, 8).setValues([updated]);
        return;
      }
    }
  }
  sheet.appendRow([
    periodType,
    periodKey,
    dVisits,
    dUnique,
    dNew,
    dReturning,
    dActivities,
    d21Complete,
    dGames,
    nowStr
  ]);
}

function readSheetObjects(ss, tabName) {
  var sheet = ss.getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var values = sheet.getDataRange().getValues();
  var headers = values[0];
  var out = [];
  for (var r = 1; r < values.length; r++) {
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      obj[String(headers[c])] = values[r][c];
    }
    out.push(obj);
  }
  return out;
}

function buildDashboardPayload(ss) {
  var tz = 'Asia/Bangkok';
  var now = new Date();
  var todayKey = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var weekKey = getIsoWeekKey(now, tz);
  var monthKey = Utilities.formatDate(now, tz, 'yyyy-MM');

  var visitors = readSheetObjects(ss, TAB_VISITOR);
  var users = readSheetObjects(ss, TAB_USER);
  var activities = readSheetObjects(ss, TAB_ACTIVITY);
  var games = readSheetObjects(ss, TAB_GAME);
  var summaries = readSheetObjects(ss, TAB_SUMMARY);

  var totalVisits = visitors.length;
  var uniqueUsers = users.length;
  var newUsers = 0;
  var returningUsers = 0;
  for (var u = 0; u < users.length; u++) {
    if (String(users[u].User_Type) === 'Returning' || Number(users[u].Visit_Count || 0) > 1) {
      returningUsers++;
    } else {
      newUsers++;
    }
  }

  var todaySummary = { visits: 0, unique: 0 };
  var weekSummary = { visits: 0, unique: 0 };
  var monthSummary = { visits: 0, unique: 0 };
  var dailyTrends = [];
  var weeklyTrends = [];
  var monthlyTrends = [];

  for (var s = 0; s < summaries.length; s++) {
    var row = summaries[s];
    var pt = String(row.Period_Type || '');
    var pk = String(row.Period_Key || '');
    var entry = {
      periodKey: pk,
      totalVisits: Number(row.Total_Visits || 0),
      uniqueVisitors: Number(row.Unique_Visitors || 0),
      newUsers: Number(row.New_Users || 0),
      returningUsers: Number(row.Returning_Users || 0),
      activitiesCount: Number(row.Activities_Count || 0),
      challenge21Completions: Number(row.Challenge_21_Completions || 0),
      gamesPlayed: Number(row.Games_Played || 0),
      updatedAt: String(row.Updated_At || '')
    };
    if (pt === 'Daily') {
      dailyTrends.push(entry);
      if (pk === todayKey) {
        todaySummary = { visits: entry.totalVisits, unique: entry.uniqueVisitors };
      }
    } else if (pt === 'Weekly') {
      weeklyTrends.push(entry);
      if (pk === weekKey) {
        weekSummary = { visits: entry.totalVisits, unique: entry.uniqueVisitors };
      }
    } else if (pt === 'Monthly') {
      monthlyTrends.push(entry);
      if (pk === monthKey) {
        monthSummary = { visits: entry.totalVisits, unique: entry.uniqueVisitors };
      }
    }
  }

  dailyTrends.sort(function (a, b) { return a.periodKey < b.periodKey ? -1 : 1; });
  weeklyTrends.sort(function (a, b) { return a.periodKey < b.periodKey ? -1 : 1; });
  monthlyTrends.sort(function (a, b) { return a.periodKey < b.periodKey ? -1 : 1; });

  var totalActivities = 0;
  var totalPageViews = 0;
  var challenge21DailyLogs = 0;
  var challenge21Completions = 0;
  var weeklyQuestCompletions = 0;
  var referralCount = 0;
  var uatCount = 0;
  var activityByCategoryMap = {};

  for (var a = 0; a < activities.length; a++) {
    var act = activities[a];
    var cnt = Number(act.Event_Count || 0);
    var cat = String(act.Activity_Category || 'general');
    if (cat === 'page_view') {
      totalPageViews += cnt;
      continue;
    }
    if (cat === 'entry_mode') {
      continue;
    }
    totalActivities += cnt;
    if (cat === 'challenge_21day') challenge21DailyLogs += cnt;
    if (cat === 'challenge_21_complete') challenge21Completions += cnt;
    if (cat === 'weekly_quest') weeklyQuestCompletions += cnt;
    if (cat === 'referral') referralCount += cnt;
    if (cat === 'uat_feedback') uatCount += cnt;

    if (!activityByCategoryMap[cat]) {
      activityByCategoryMap[cat] = { category: cat, count: 0 };
    }
    activityByCategoryMap[cat].count += cnt;
  }

  var activityByCategory = Object.keys(activityByCategoryMap).map(function (k) {
    return activityByCategoryMap[k];
  }).sort(function (x, y) { return y.count - x.count; });

  var totalGamePlays = 0;
  var gameStats = games.map(function (g) {
    var cnt = Number(g.Play_Count || 0);
    totalGamePlays += cnt;
    return {
      gameKey: String(g.Game_Key || ''),
      gameName: String(g.Game_Name || ''),
      category: String(g.Category || ''),
      playCount: cnt,
      lastPlayedDate: String(g.Last_Played_Date || '')
    };
  }).sort(function (x, y) { return y.playCount - x.playCount; });

  var recentVisitors = visitors.slice(-25).reverse().map(function (v) {
    return {
      dateKey: String(v.Date_Key || ''),
      timeTh: String(v.Time_TH || ''),
      pagePath: String(v.Page_Path || '/'),
      deviceType: String(v.Device_Type || ''),
      browserType: String(v.Browser_Type || '')
    };
  });

  return {
    ok: true,
    spreadsheetUrl: ss.getUrl(),
    spreadsheetId: ss.getId(),
    title: ss.getName(),
    generatedAt: Utilities.formatDate(now, tz, 'dd/MM/yyyy HH:mm:ss'),
    kpis: {
      totalVisits: totalVisits,
      uniqueUsers: uniqueUsers,
      newUsers: newUsers,
      returningUsers: returningUsers,
      todayVisitors: todaySummary.unique,
      todayVisits: todaySummary.visits,
      weekVisitors: weekSummary.unique,
      weekVisits: weekSummary.visits,
      monthVisitors: monthSummary.unique,
      monthVisits: monthSummary.visits,
      totalActivities: totalActivities,
      totalPageViews: totalPageViews,
      challenge21DailyLogs: challenge21DailyLogs,
      challenge21Completions: challenge21Completions,
      weeklyQuestCompletions: weeklyQuestCompletions,
      totalGamePlays: totalGamePlays,
      referralCount: referralCount,
      uatCount: uatCount
    },
    gameStats: gameStats,
    activityByCategory: activityByCategory,
    recentVisitors: recentVisitors,
    dailyTrends: dailyTrends.slice(-30),
    weeklyTrends: weeklyTrends.slice(-12),
    monthlyTrends: monthlyTrends.slice(-12)
  };
}
`;
