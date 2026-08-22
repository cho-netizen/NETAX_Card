// ===== 설정 =====
const CALENDAR_ID = 'primary';
const CONSULT_DURATION_MIN = 60;
const BUSINESS_HOURS = { start: 9, end: 18 };
const SHEET_ID = '1HMMKMd0bp7kjK7Z8oSMJy2TSXFKB0EUC1XCIjSsfrmQ';

// SOLAPI SMS 설정
const SOLAPI_KEY = 'NCSUBETZSJCTEJVJ';
const SOLAPI_SECRET = 'XAZUBMADQ19OG7XLAWBBKR93TI0RRWQB';
const SOLAPI_FROM = '0313429354'; // 2026.07 변경: 개인 휴대폰 → 사무실 전화(031-342-9354, 솔라피 전화가입증명원 등록완료)
const OWNER_PHONE = '01000000000'; // ⚠️ 세무사님 본인 번호로 교체하세요 — 신청/확정 시 이 번호로 알림문자가 갑니다

// ===== 캘린더 색상 설정 =====
const COLOR_PENDING = '11';    // 신청 대기 (토마토, 붉은 계통)
const COLOR_CONFIRMED = '9';   // 확정 처리 시 자동으로 지정할 색(블루베리)
// 2026.07: 특정 색상 이름 몇 개를 딱 맞추는 방식(BLUEISH_COLORS)은 구글이 캘린더 색상
// 팔레트를 늘리면서(코발트 등 신규 색상 추가) 더 이상 안전하지 않다고 판단해 제거함.
// 대신 "신청 대기 색(COLOR_PENDING)이 아닌 다른 색으로 바뀌었는지"만 확인 — 어떤 색을
// 고르든(코발트든 공작이든 그 무엇이든) 원래 대기색만 아니면 확정으로 인식한다.

// ===== HTTP 엔드포인트 =====
function doGet(e) {
  const action = e.parameter.action;
  const date = e.parameter.date;

  if (action === 'availability') {
    return getAvailability(date);
  }
  if (action === 'getBookings') {
    return getBookings();
  }
  return jsonResponse({ error: 'unknown action' });
}

function doPost(e) {
  const body = JSON.parse(e.postData.contents);
  if (body.action === 'apply') {
    return createApplication(body);
  }
  if (body.action === 'approve') {
    return approveApplication(body);
  }
  if (body.action === 'reject') {
    return rejectApplication(body);
  }
  return jsonResponse({ error: 'unknown action' });
}

// ===== 예약 가능 시간 조회 (신청 시점 기준 24시간 이후만 노출) =====
function getAvailability(dateStr) {
  const cal = CalendarApp.getCalendarById(CALENDAR_ID);
  const date = new Date(dateStr + 'T00:00:00+09:00');
  const dow = date.getDay();
  if (dow === 0 || dow === 6) return jsonResponse({ date: dateStr, slots: [] });

  const allowedHours = [10, 11, 14, 15, 16];

  const dayStart = new Date(date); dayStart.setHours(BUSINESS_HOURS.start, 0, 0, 0);
  const dayEnd   = new Date(date); dayEnd.setHours(BUSINESS_HOURS.end, 0, 0, 0);

  const busy = cal.getEvents(dayStart, dayEnd)
    .filter(ev => ev.getTransparency() !== CalendarApp.EventTransparency.TRANSPARENT)
    .map(ev => {
      if (ev.isAllDayEvent()) {
        return { start: dayStart, end: dayEnd };
      }
      return { start: ev.getStartTime(), end: ev.getEndTime() };
    });

  const slots = [];
  const now = new Date();
  const cutoff = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  allowedHours.forEach(hour => {
    const cursor = new Date(date); cursor.setHours(hour, 0, 0, 0);
    const slotEnd = new Date(cursor.getTime() + CONSULT_DURATION_MIN * 60000);
    const overlap = busy.some(b => cursor < b.end && slotEnd > b.start);
    if (!overlap && cursor > cutoff) {
      slots.push(Utilities.formatDate(cursor, 'Asia/Seoul', 'HH:mm'));
    }
  });

  return jsonResponse({ date: dateStr, slots });
}

// ===== 신청 생성 =====
function createApplication(body) {
  const { date, time, name, phone, type, situation, statuses } = body;
  const cal = CalendarApp.getCalendarById(CALENDAR_ID);
  const start = new Date(`${date}T${time}:00+09:00`);
  const end   = new Date(start.getTime() + CONSULT_DURATION_MIN * 60000);

  const conflict = cal.getEvents(start, end).length > 0;
  if (conflict) {
    return jsonResponse({ success: false, error: '방금 다른 신청이 접수되어 마감된 시간입니다. 다시 선택해 주세요.' });
  }

  const desc = [
    `연락처: ${phone}`,
    `고객유형: ${type}`,
    `현재 세무처리: ${(statuses || []).join(', ') || '-'}`,
    `상황: ${situation}`,
    `출처: netax.kr 랜딩페이지`
  ].join('\n');

  const event = cal.createEvent(`${name}`, start, end, { description: desc });
  event.setColor(COLOR_PENDING);

  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName('Applications') || ss.insertSheet('Applications');

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['신청일시', '성함', '전화', '고객유형', '현재 세무처리', '상황', '예약일', '예약시간', '출처', '상태', '확정일', '이벤트ID']);
  }
  if (sheet.getRange(1, 12).getValue() === '') {
    sheet.getRange(1, 12).setValue('이벤트ID');
  }

  sheet.appendRow([new Date(), name, phone, type, (statuses||[]).join(', '), situation, date, time, 'netax.kr', '신청', '', event.getId()]);

  // 세무사님 본인에게도 새 신청 알림
  const ownerMsg = `[새 상담신청] ${name} (${phone})\n${date} ${time}\n상황: ${situation}`;
  sendSMS(OWNER_PHONE, ownerMsg);

  return jsonResponse({ success: true, eventId: event.getId() });
}

// ===== 신청 목록 조회 =====
function getBookings() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName('Applications');
  if (!sheet) return jsonResponse({ bookings: [] });

  const data = sheet.getDataRange().getValues();
  const bookings = [];

  for (let i = 1; i < data.length; i++) {
    bookings.push({
      date: data[i][0] ? Utilities.formatDate(new Date(data[i][0]), 'Asia/Seoul', 'yyyy-MM-dd HH:mm') : '',
      name: data[i][1],
      phone: data[i][2],
      type: data[i][3],
      statuses: data[i][4],
      situation: data[i][5],
      reservedDate: data[i][6],
      reservedTime: data[i][7],
      source: data[i][8],
      status: data[i][9],
      approvedDate: data[i][10],
      eventId: data[i][11] || ''
    });
  }

  return jsonResponse({ bookings });
}

// ===== 신청 승인 (공통 처리 로직) =====
function finalizeApproval(rowIndex, eventId, phone, reservedDate, reservedTime) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName('Applications');

  sheet.getRange(rowIndex, 10).setValue('확정');
  sheet.getRange(rowIndex, 11).setValue(new Date());

  if (eventId) {
    const cal = CalendarApp.getCalendarById(CALENDAR_ID);
    const event = cal.getEventById(eventId);
    // 아직 대기색 그대로면 확정색으로 바꿔주고, 세무사님이 이미 다른 색으로 손수 바꿔두셨다면
    // 그 선택을 존중해서 그대로 둔다(어떤 색을 고르셨든 상관없이 덮어쓰지 않음).
    if (event && event.getColor() === COLOR_PENDING) {
      event.setColor(COLOR_CONFIRMED);
    }
  }

  const message = `상담신청이 신청하신대로 확정되었습니다. ${reservedDate} ${reservedTime}`;
  sendSMS(phone, message);

  // 세무사님 본인에게도 확정 알림 (수동승인·자동감지 둘 다 이 함수를 거치므로 여기 한 곳에만 추가하면 됨)
  const customerName = sheet.getRange(rowIndex, 2).getValue();
  const ownerMsg = `[확정] ${customerName} (${phone})\n${reservedDate} ${reservedTime}`;
  sendSMS(OWNER_PHONE, ownerMsg);
}

function approveApplication(body) {
  const { rowIndex, eventId, phone, reservedDate, reservedTime } = body;
  finalizeApproval(rowIndex, eventId, phone, reservedDate, reservedTime);
  return jsonResponse({ success: true, message: '승인되었습니다.' });
}

// ===== 신청 거절 =====
function rejectApplication(body) {
  const { rowIndex, phone } = body;
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName('Applications');

  sheet.getRange(rowIndex, 10).setValue('거절');

  const message = '상담신청이 취소되었습니다. 다음 기회에 이용하여 주세요.';
  sendSMS(phone, message);

  return jsonResponse({ success: true, message: '거절되었습니다.' });
}

// =========================================================
// 캘린더 수동 색상 변경 감지 (시간기반 트리거)
// =========================================================
function checkCalendarSync() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName('Applications');
  if (!sheet) return;

  const data = sheet.getDataRange().getValues();
  const cal = CalendarApp.getCalendarById(CALENDAR_ID);

  for (let i = 1; i < data.length; i++) {
    const status = data[i][9];
    const eventId = data[i][11];
    if (status !== '신청' || !eventId) continue;

    const event = cal.getEventById(eventId);
    if (!event) continue;

    // "대기색(COLOR_PENDING)이 아닌 다른 색으로 바뀌었으면" 확정으로 처리 — 특정 색상 몇 개만
    // 딱 맞추던 예전 방식(BLUEISH_COLORS)보다 훨씬 안전하다(구글 팔레트가 바뀌어도 안 깨짐).
    const currentColor = event.getColor();
    if (currentColor && currentColor !== COLOR_PENDING) {
      // 2026.07 수정: data[i]는 시트의 (i+1)행에 대응한다(data[0]=헤더=1행).
      // 기존 i+2는 항상 실제 대상보다 한 행 아래를 잘못 확정 처리하던 오프바이원 버그였음.
      const rowIndex = i + 1;
      const phone = data[i][2];
      const reservedDate = data[i][6];
      const reservedTime = data[i][7];
      finalizeApproval(rowIndex, eventId, phone, reservedDate, reservedTime);
    }
  }
}

function setupCalendarSyncTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'checkCalendarSync') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('checkCalendarSync')
    .timeBased()
    .everyMinutes(10)
    .create();
}

// =========================================================
// SMS 발송 (SOLAPI) — 공식 Apps Script 예제 방식으로 재작성
// (날짜: ISO8601 / 서명: hex / 헤더키: 소문자 / 바디: 단수 message)
// =========================================================
function sendSMS(to, message) {
  if (!to || !message) {
    Logger.log('전화번호 또는 메시지 없음');
    return { success: false, error: '전화번호 누락' };
  }

  const toNum = to.replace(/-/g, '');
  const fromNum = SOLAPI_FROM.replace(/-/g, '');

  const date = new Date().toISOString();
  const salt = Utilities.getUuid().replace(/-/g, '');

  const rawSignature = Utilities.computeHmacSha256Signature(date + salt, SOLAPI_SECRET);
  const signature = rawSignature.reduce((str, chr) => {
    chr = (chr < 0 ? chr + 256 : chr).toString(16);
    return str + (chr.length === 1 ? '0' : '') + chr;
  }, '');

  const payload = {
    message: {
      to: toNum,
      from: fromNum,
      text: message
    }
  };

  const options = {
    method: 'post',
    headers: {
      'Authorization': `HMAC-SHA256 apiKey=${SOLAPI_KEY}, date=${date}, salt=${salt}, signature=${signature}`,
      'Content-Type': 'application/json'
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  try {
    const response = UrlFetchApp.fetch('https://api.solapi.com/messages/v4/send', options);
    const code = response.getResponseCode();
    const result = JSON.parse(response.getContentText());
    if (code !== 200 && code !== 201) {
      Logger.log('SMS 발송 실패 (코드 ' + code + '): ' + JSON.stringify(result));
    } else {
      Logger.log('SMS 발송 성공: ' + JSON.stringify(result));
    }
    return result;
  } catch (error) {
    Logger.log('SMS 발송 오류: ' + error.toString());
    return { success: false, error: error.toString() };
  }
}

// ===== JSON 응답 =====
function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
