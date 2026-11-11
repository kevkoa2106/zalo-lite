import { expect, test } from "bun:test";
import { applyReaction, callInfo, normalize, previewOf, reactionTarget } from "./normalize";

test("text from self", () => {
  const m = normalize({ msgId: "1", cliMsgId: "2", uidFrom: "0", msgType: "webchat", content: "chào", ts: "1700000000000" }, "t", 0, "me");
  expect(m).toMatchObject({ id: "1", from: "me", kind: "text", text: "chào", ts: 1700000000000 });
  expect(previewOf(m)).toBe("chào");
});

test("photo with params and quote", () => {
  const m = normalize(
    {
      msgId: "3", uidFrom: "u9", dName: "Gia Minh", msgType: "chat.photo", ts: "1",
      content: { href: "https://x/p.jpg", thumb: "https://x/t.jpg", params: '{"width":800,"height":600}', description: "" },
      quote: { ownerId: "me", fromD: "Khoa", msg: "hi", cliMsgType: 1 },
    },
    "g", 1, "me",
  );
  expect(m.kind).toBe("photo");
  expect(m.attach?.params).toEqual({ width: 800, height: 600 });
  expect(m.quote).toEqual({ from: "me", dName: "Khoa", text: "hi" });
  expect(previewOf(m)).toBe("Hình ảnh");
});

test("keeps album metadata on the attachment after the raw message is pruned", () => {
  const m = normalize({
    msgId: "12", uidFrom: "u9", msgType: "chat.photo",
    extMsgProp: '{"groupMediaMsg":{"groupLayoutId":"1700000000000"}}',
    content: { params: { idInGroup: 2 } },
  }, "g", 1, "me");
  expect(m.attach).toMatchObject({ groupLayoutId: "1700000000000", idInGroup: 2 });
});

test("quote keeps the quoted message's ids and ts; mentions keep their ranges", () => {
  const m = normalize(
    {
      msgId: "9", uidFrom: "u9", dName: "Timmy", msgType: "webchat", ts: "5", content: "@Billie",
      quote: { ownerId: "u2", fromD: "Billie", msg: "hi", cliMsgType: 1, globalMsgId: 123, cliMsgId: 45, ts: "100" },
      mentions: [{ uid: "u2", pos: 0, len: 7, type: 0 }],
    },
    "g", 1, "me",
  );
  expect(m.quote).toEqual({ from: "u2", dName: "Billie", text: "hi", id: "123", cliMsgId: "45", ts: 100 });
  expect(m.mentions).toEqual([{ uid: "u2", pos: 0, len: 7 }]);
  expect(normalize({ msgId: "10", uidFrom: "u", msgType: "webchat", ts: "1", content: "x" }, "g", 1, "me").mentions).toBeUndefined();
});

test("a photo caption in title is kept when description is empty, with its mention", () => {
  const m = normalize(
    { msgId: "11", uidFrom: "u", msgType: "chat.photo", ts: "1", content: { title: "@An xem", description: "", href: "h" }, mentions: [{ uid: "u2", pos: 0, len: 3, type: 0 }] },
    "g", 1, "me",
  );
  expect(m.text).toBe("@An xem");
  expect(m.mentions).toEqual([{ uid: "u2", pos: 0, len: 3 }]);
});

test("recalled and unknown types", () => {
  expect(normalize({ msgId: "4", uidFrom: "u", msgType: "chat.undo", content: {}, ts: "1" }, "t", 0, "me").undone).toBe(true);
  expect(normalize({ msgId: "5", uidFrom: "u", msgType: "chat.location.new", content: {}, ts: "1" }, "t", 0, "me").kind).toBe("other");
});

test("call bubbles follow Zalo PC titles", () => {
  const raw = (action: string, params: object) => ({ msgId: "9", uidFrom: "u", msgType: "chat.recommended", content: { action, params: JSON.stringify(params) }, ts: "1" });
  const m = normalize(raw("recommened.calltime", { duration: 17, calltype: 0, isCaller: false }), "t", 0, "me");
  expect(m.kind).toBe("call");
  expect(m.attach?.call).toMatchObject({ title: "Cuộc gọi thoại đến", detail: "0 phút 17 giây", tone: "ok" });
  expect(previewOf(m)).toBe("[Cuộc gọi thoại đến]");
  expect(callInfo("recommened.misscall", { isCaller: false, calltype: 0 })).toMatchObject({ title: "Bạn bị nhỡ", detail: "Cuộc gọi thoại", tone: "missed" });
  expect(callInfo("recommened.misscall", { isCaller: false, calltype: 1, reason: 3 })).toMatchObject({ title: "Bạn đã từ chối", detail: "Cuộc gọi video", tone: "rejected" });
  expect(callInfo("recommened.misscall", { isCaller: true, reason: 2 })).toMatchObject({ title: "Cuộc gọi thoại đi", detail: "0 phút 0 giây" });
  expect(callInfo("recommened.calltime", { duration: 3725, isCaller: true }).detail).toBe("1 giờ 2 phút 5 giây");
});

test("reactions apply from both the live event and the offline sync, whose content is still JSON text", () => {
  const data = (content: unknown, uidFrom = "7") => ({ msgId: "r1", cliMsgId: "c", msgType: "reaction", uidFrom, idTo: "g", ts: "1", ttl: 0, content });
  const body = { rMsg: [{ gMsgID: "123", cMsgID: "5", msgType: 1 }], rIcon: "/-heart", rType: 0, source: 6 };
  const reactions: Record<string, string> = {};
  applyReaction(reactions, { data: data(JSON.stringify(body)), isSelf: false }, "me"); // old_reactions (cmd 610/611)
  applyReaction(reactions, { data: data(body, "0"), isSelf: true }, "me"); // live reaction (cmd 612), from me
  expect(reactions).toEqual({ "7": "/-heart", me: "/-heart" });
  expect(reactionTarget({ data: data(JSON.stringify(body)) })).toBe("123");
  applyReaction(reactions, { data: data({ ...body, rIcon: "", rType: -1 }), isSelf: false }, "me");
  expect(reactions).toEqual({ me: "/-heart" });
});
