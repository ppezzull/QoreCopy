// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title QoreCopyJournal
/// @notice Writes a copy-trading receipt into the QoreChain Native (CosmWasm)
/// contract `qday-receipts`, in the same transaction, through the CrossVM
/// bridge precompile at 0x...0901. The receipt and the state change on this
/// side succeed together or are undone together. No owner, no upgrade path.
contract QoreCopyJournal {
    /// The CrossVM bridge precompile.
    address public constant BRIDGE = 0x0000000000000000000000000000000000000901;
    /// Target VM 1 = QoreChain Native (CosmWasm).
    uint8 public constant NATIVE = 1;

    /// The Native receipts contract (bech32 qor1...). It must be on the
    /// bridge allowlist, which governance sets.
    string public receipts;
    /// Receipts recorded on the EVM side.
    uint256 public records;

    event Recorded(uint256 indexed id, address indexed sender, string note, bytes nativeReply);

    error BadNote();
    error BridgeCallFailed(bytes reason);
    error BridgeNotActive();
    error Undone();

    constructor(string memory receiptsContract) {
        receipts = receiptsContract;
    }

    /// One receipt: count it here, and record it on the Native side.
    /// A failed bridge call or an inactive bridge reverts everything.
    function record(string calldata note) external returns (bytes memory reply) {
        reply = _record(note);
    }

    /// Solidity cannot call an external function internally, and going through
    /// `this` would change msg.sender, so the body lives in an internal helper.
    function _record(string calldata note) internal returns (bytes memory reply) {
        _checkNote(bytes(note));
        records += 1;
        bytes memory payload = bytes(string.concat('{"record":{"note":"', note, '"}}'));
        (bool ok, bytes memory ret) =
            BRIDGE.call(abi.encodeWithSignature("executeCrossVMCall(uint8,string,bytes)", NATIVE, receipts, payload));
        if (!ok) revert BridgeCallFailed(ret); // the Native side refused: all undone
        // Where the precompile is not active, the call "succeeds" with no data.
        if (ret.length == 0) revert BridgeNotActive();
        // The bridge answers with the Native reply ABI-encoded as `bytes`
        // (published interface); older nodes returned the raw bytes.
        if (ret.length >= 64 && uint256(bytes32(ret)) == 32) {
            reply = abi.decode(ret, (bytes));
        } else {
            reply = ret;
        }
        emit Recorded(records, msg.sender, note, reply);
    }

    /// Records a receipt and then reverts, to prove on chain that the whole
    /// transaction (receipt included) is undone.
    function recordAndRevert(string calldata note) external {
        _record(note);
        revert Undone();
    }

    /// The note goes into a JSON string: 1 to 140 printable ASCII
    /// characters, no quote and no backslash, so it cannot change the message.
    function _checkNote(bytes memory n) private pure {
        if (n.length == 0 || n.length > 140) revert BadNote();
        for (uint256 i; i < n.length; ++i) {
            bytes1 b = n[i];
            if (b < 0x20 || b > 0x7e || b == '"' || b == "\\") revert BadNote();
        }
    }
}
