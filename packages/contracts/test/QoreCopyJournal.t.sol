// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// A green test here proves the record logic only. Foundry's EVM has no real
// QoreChain precompile: the bridge is a FakeBridge etched at the precompile
// address with vm.etch, like the official workshop code. It says nothing
// about the live bridge, which only the testnet evidence run can show.

import {Test} from "forge-std/Test.sol";
import {QoreCopyJournal} from "../src/QoreCopyJournal.sol";

/// Stand-in for the CrossVM bridge precompile. Records the last call and can
/// be told to refuse everything, like a Native side that rejects.
contract FakeBridge {
    uint8 public lastVm;
    string public lastTarget;
    bytes public lastPayload;
    uint256 public calls;
    bool public refuseAll;

    function setRefuseAll(bool v) external {
        refuseAll = v;
    }

    function executeCrossVMCall(uint8 vm_, string calldata target, bytes calldata payload)
        external
        returns (bytes memory)
    {
        if (refuseAll) revert("refused on purpose by the Native contract");
        lastVm = vm_;
        lastTarget = target;
        lastPayload = payload;
        calls++;
        return bytes('{"id":1}');
    }
}

contract QoreCopyJournalTest is Test {
    address constant BRIDGE = 0x0000000000000000000000000000000000000901;
    string constant TARGET = "qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8";
    QoreCopyJournal journal;

    function setUp() public {
        vm.etch(BRIDGE, address(new FakeBridge()).code);
        journal = new QoreCopyJournal(TARGET);
    }

    function test_recordSendsExactPayloadAndTarget() public {
        bytes memory reply = journal.record("qc1|t:qor1q8xqrz|p:2|a:QOR:500000:fUSD:268|h:55EF8E91");
        assertEq(journal.records(), 1);
        assertEq(reply, bytes('{"id":1}'));
        FakeBridge b = FakeBridge(BRIDGE);
        assertEq(b.calls(), 1);
        assertEq(b.lastVm(), 1);
        assertEq(b.lastTarget(), TARGET);
        assertEq(b.lastPayload(), bytes('{"record":{"note":"qc1|t:qor1q8xqrz|p:2|a:QOR:500000:fUSD:268|h:55EF8E91"}}'));
    }

    function test_recordEmitsEventWithSender() public {
        address follower = makeAddr("follower");
        vm.expectEmit(true, true, true, true, address(journal));
        emit QoreCopyJournal.Recorded(1, follower, "hello", bytes('{"id":1}'));
        vm.prank(follower);
        journal.record("hello");
        assertEq(journal.records(), 1);
    }

    function test_recordAccepts140Chars() public {
        journal.record(_letters(140));
        assertEq(journal.records(), 1);
    }

    function test_emptyNoteReverts() public {
        vm.expectRevert(QoreCopyJournal.BadNote.selector);
        journal.record("");
        assertEq(journal.records(), 0);
    }

    function test_noteTooLongReverts() public {
        vm.expectRevert(QoreCopyJournal.BadNote.selector);
        journal.record(_letters(141));
        assertEq(journal.records(), 0);
    }

    function test_nonPrintableNoteReverts() public {
        vm.expectRevert(QoreCopyJournal.BadNote.selector);
        journal.record("line\nbreak");
        assertEq(journal.records(), 0);
    }

    function test_noteWithQuoteReverts() public {
        vm.expectRevert(QoreCopyJournal.BadNote.selector);
        journal.record('quote " inside');
        assertEq(journal.records(), 0);
    }

    function test_noteWithBackslashReverts() public {
        vm.expectRevert(QoreCopyJournal.BadNote.selector);
        journal.record("back\\slash");
        assertEq(journal.records(), 0);
    }

    function test_noteCannotInjectJson() public {
        vm.expectRevert(QoreCopyJournal.BadNote.selector);
        journal.record('x"}},"fail":{"');
        assertEq(journal.records(), 0);
    }

    function test_inactiveBridgeIsAnError() public {
        vm.etch(BRIDGE, hex"");
        vm.expectRevert(QoreCopyJournal.BridgeNotActive.selector);
        journal.record("hello");
        assertEq(journal.records(), 0);
    }

    function test_refusingBridgeIsAnError() public {
        FakeBridge(BRIDGE).setRefuseAll(true);
        bytes memory reason = abi.encodeWithSignature("Error(string)", "refused on purpose by the Native contract");
        vm.expectRevert(abi.encodeWithSelector(QoreCopyJournal.BridgeCallFailed.selector, reason));
        journal.record("hello");
        FakeBridge(BRIDGE).setRefuseAll(false);
        assertEq(journal.records(), 0);
    }

    function test_recordAndRevertUndoesEverything() public {
        vm.expectRevert(QoreCopyJournal.Undone.selector);
        journal.recordAndRevert("will be undone");
        assertEq(journal.records(), 0);
        // The bridge call happens and is rolled back with the whole transaction.
        assertEq(FakeBridge(BRIDGE).calls(), 0);
    }

    /// Fuzz: a string is accepted if and only if it satisfies the note rule.
    /// `_noteOk` is a Solidity mirror of the contract's `_checkNote`.
    function testFuzz_noteRuleMatchesMirror(string memory note) public {
        if (_noteOk(note)) {
            journal.record(note);
            assertEq(journal.records(), 1);
        } else {
            vm.expectRevert(QoreCopyJournal.BadNote.selector);
            journal.record(note);
            assertEq(journal.records(), 0);
        }
    }

    function _noteOk(string memory s) internal pure returns (bool) {
        bytes memory n = bytes(s);
        if (n.length == 0 || n.length > 140) return false;
        for (uint256 i; i < n.length; ++i) {
            bytes1 b = n[i];
            if (b < 0x20 || b > 0x7e || b == '"' || b == "\\") return false;
        }
        return true;
    }

    function _letters(uint256 n) internal pure returns (string memory) {
        bytes memory b = new bytes(n);
        for (uint256 i; i < n; ++i) b[i] = "a";
        return string(b);
    }
}

/// The invariant handler. It persists across the run, so its ghost counter
/// `successfulRecords` is the number of bridge calls that did not revert.
contract JournalHandler is Test {
    address constant BRIDGE = 0x0000000000000000000000000000000000000901;
    string constant TARGET = "qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8";

    QoreCopyJournal public journal;
    string[] public validNotes;
    string[] public invalidNotes;
    uint256 public successfulRecords;

    constructor() {
        vm.etch(BRIDGE, address(new FakeBridge()).code);
        journal = new QoreCopyJournal(TARGET);
        validNotes.push("qc1|t:qor1q8xqrz|p:2|a:QOR:500000:fUSD:268|h:55EF8E91");
        validNotes.push("hello");
        invalidNotes.push("");
        invalidNotes.push('x"}},"fail":{"');
        invalidNotes.push("line\nbreak");
    }

    function recordValid(uint256 i) external {
        journal.record(validNotes[i % validNotes.length]);
        successfulRecords++;
    }

    function recordInvalid(uint256 i) external {
        vm.expectRevert(QoreCopyJournal.BadNote.selector);
        journal.record(invalidNotes[i % invalidNotes.length]);
    }

    function recordBridgeRefuses(uint256) external {
        FakeBridge(BRIDGE).setRefuseAll(true);
        vm.expectRevert(QoreCopyJournal.BridgeCallFailed.selector);
        journal.record(validNotes[0]);
        FakeBridge(BRIDGE).setRefuseAll(false);
    }

    function recordAndRevert(uint256 i) external {
        vm.expectRevert(QoreCopyJournal.Undone.selector);
        journal.recordAndRevert(validNotes[i % validNotes.length]);
    }
}

contract QoreCopyJournalInvariantTest is Test {
    JournalHandler handler;

    function setUp() public {
        handler = new JournalHandler();
        targetContract(address(handler));
    }

    function invariant_recordsEqualsSuccessfulBridgeCalls() public view {
        assertEq(handler.journal().records(), handler.successfulRecords());
    }
}
