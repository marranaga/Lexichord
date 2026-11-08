# Hardware notes

Answers open question 1 in `REQUIREMENTS.md` (which protocol the author's machine uses).

## Status

- [ ] **Not yet checked on a real machine.** The serial source is covered by unit tests against a fake
      port, and the `serialport` native binding loads under both Node and Electron. No steno machine
      was attached when it was written.

## Find your machine's protocol

In Plover: **Configure → Machine**. Lexichord v1 reads **Gemini PR** only (9600 baud, 8 data bits,
1 stop bit, no parity). Machines running QMK firmware (the Georgi, for example) can send it;
professional writers vary, so look for **Gemini PR** in Plover's Machine list. TX Bolt and Stentura
machines are not supported yet.

## Check Lexichord against your machine

1. **Close Plover** (and anything else using the machine's port). Only one program can hold the port.
2. Plug the machine in and note its COM port (Device Manager → Ports).
3. Start Lexichord, pick that port in the device bar, and confirm the status turns **Connected**.
4. Stroke a few words and confirm the **Last stroke** readout in the top bar matches what you pressed.
   Try a stroke with the number bar, one with the star, and a right-hand-only stroke such as `-T`.
5. If you can, capture a few raw packets from your machine and add them to
   `tests/fixtures/gemini/packets.json`; the current fixtures are computed from the protocol docs, not
   recorded from hardware.
6. Unplug and replug the machine; the status should go **Disconnected**, then **Connected** on its own.

Record the result here: machine model, protocol, COM port settings, and anything that behaved oddly.
