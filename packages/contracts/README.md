# QoreCopy contracts

`QoreCopyJournal.sol`: an EVM contract that writes a copy-trading receipt into the QoreChain Native (CosmWasm) contract `qday-receipts`, in the same transaction, through the CrossVM bridge precompile at `0x...0901`. `record(note)` validates the note (1 to 140 printable ASCII characters, no `"` and no `\`, so it cannot inject JSON), increments the `records` counter and calls the bridge with payload `{"record":{"note":"..."}}` towards the receipts contract. A failed bridge call or an inactive bridge reverts everything. `recordAndRevert(note)` records and then reverts, to prove on chain that the whole transaction (receipt included) is undone. No owner, no upgrade path.

## Tests

```
forge test
forge build
```

The tests cover valid and invalid notes (empty, too long, non-printable, quote, backslash, JSON injection), the exact payload and target sent to the bridge, the event, an absent bridge (`BridgeNotActive`), a refusing bridge (`BridgeCallFailed`), `recordAndRevert`, a fuzz test (a string is accepted if and only if it satisfies the note rule) and an invariant (`records()` equals the number of successful bridge calls, under any mixed sequence of calls).

A green test here proves the record logic only: Foundry's EVM has no real QoreChain precompile. The bridge is a `FakeBridge` contract etched at the precompile address with `vm.etch`, the same approach as the official workshop code. Only the testnet evidence run can say anything about the live bridge.

## Deploy

```
RECEIPTS_CONTRACT=qor1... forge script script/QoreCopyJournal.s.sol --rpc-url qorechain_testnet --broadcast
```

## Credit

The contract, the tests and the deploy script follow the pattern of the official workshop [`qorechain/build-before-qday`](https://github.com/qorechain/build-before-qday), workshop-3 `02-cross-vm`, `CrossVmCheckout.sol`.
