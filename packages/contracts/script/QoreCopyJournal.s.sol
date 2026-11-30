// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {QoreCopyJournal} from "../src/QoreCopyJournal.sol";

/// Deploys QoreCopyJournal pointing at the Native receipts contract.
///   RECEIPTS_CONTRACT=qor1... forge script script/QoreCopyJournal.s.sol --rpc-url qorechain_testnet --broadcast
contract Deploy is Script {
    function run() external {
        string memory receipts = vm.envString("RECEIPTS_CONTRACT");
        vm.startBroadcast(vm.envUint("PRIVATE_KEY"));
        QoreCopyJournal journal = new QoreCopyJournal(receipts);
        vm.stopBroadcast();
        console.log("QoreCopyJournal", address(journal));
    }
}
