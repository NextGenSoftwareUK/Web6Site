"""Send a disposable link command using an already-authorized Telegram Test DC2 session."""
import asyncio
import json
import os
import re
import sys


async def main(request):
    from telethon import TelegramClient, functions
    from telethon.sessions import StringSession

    session = StringSession(os.environ["TRACK10_TELEGRAM_TEST_SESSION"])
    if (session.dc_id, session.server_address) != (2, "149.154.167.40") or session.port not in (80, 443):
        raise ValueError("The session must use Telegram Test DC2.")
    client = TelegramClient(session, int(os.environ["TRACK10_TELEGRAM_API_ID"]),
                            os.environ["TRACK10_TELEGRAM_API_HASH"], connection_retries=0)
    await client.connect()
    try:
        if not (await client(functions.help.GetConfigRequest())).test_mode:
            raise ValueError("Telegram did not confirm its test environment.")
        user = await client.get_me()
        if user is None or user.bot or user.id != int(os.environ["TRACK10_TELEGRAM_TEST_USER_ID"]):
            raise ValueError("Unexpected Telegram test user.")
        bot = await client.get_entity(request["botUsername"])
        if not getattr(bot, "bot", False) or bot.id != int(request["botId"]):
            raise ValueError("Unexpected Telegram test bot.")
        if request["action"] == "send" and re.fullmatch(r"link [A-Z0-9]{8}", request["message"]):
            sent = await client.send_message(bot, request["message"])
            return {"id": sent.id}
        if request["action"] in ("confirm", "cleanup") and isinstance(request["messageId"], int) and request["messageId"] > 0:
            original = await client.get_messages(bot, ids=request["messageId"])
            if not original or not original.out or original.raw_text != request["message"]:
                raise ValueError("Telegram did not return the fixture link command.")
            reply_id = None
            async for message in client.iter_messages(bot, limit=10, min_id=original.id, reverse=True):
                if message.out:
                    break
                if message.sender_id == bot.id and message.raw_text == "Linked! This chat now talks to your OASIS agent.":
                    reply_id = message.id
                    break
            if request["action"] == "confirm":
                return {"received": reply_id is not None}
            await client.delete_messages(bot, [original.id, reply_id] if reply_id else [original.id], revoke=True)
            return {"cleaned": True}
        raise ValueError("Unsupported Telegram fixture action.")
    finally:
        await client.disconnect()


if __name__ == "__main__":
    try:
        print(json.dumps(asyncio.run(asyncio.wait_for(main(json.load(sys.stdin)), timeout=18))))
    except Exception as exc:
        print(f"Telegram test client failed: {type(exc).__name__}", file=sys.stderr)
        raise SystemExit(1)
