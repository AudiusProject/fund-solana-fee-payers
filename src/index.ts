import { Keypair, PublicKey } from "@solana/web3.js";
import fs from "fs";
import { Command, Option, program } from "commander";
import { fundFeePayers } from "./fundFeePayers";

const fundCommand = new Command("fund");

fundCommand.description(
  "Funds fee payers from a funder wallet to the target amount"
);

fundCommand.addOption(
  new Option(
    "-a, --feePayerAddresses <PATH>",
    "Path to a JSON file containing a list of addresses."
  )
    .argParser((filename) =>
      filename
        ? (JSON.parse(fs.readFileSync(filename, "utf-8")) as string[]).map(
            (address) => new PublicKey(address)
          )
        : undefined
    )
    .env("FEE_PAYER_ADDRESSES")
    .makeOptionMandatory(true)
);

fundCommand.addOption(
  new Option(
    "-k, --keypair <PATH>",
    "Path to a JSON file containing the secret key of the funder wallet."
  )
    .argParser((filename) =>
      filename
        ? Keypair.fromSecretKey(
            Uint8Array.from(
              JSON.parse(fs.readFileSync(filename, "utf-8")) as number[]
            )
          )
        : undefined
    )
    .env("FUNDER_KEYPAIR")
    .makeOptionMandatory(true)
);

fundCommand.addOption(
  new Option(
    "-t, --target <NUMBER>",
    "The amount of SOL each of the fee payers should be funded to."
  ).default("1.5")
);

fundCommand.addOption(
  new Option("-u, --url <URL>", "URL for Solana's JSON RPC")
    .env("SOLANA_CLUSTER_ENDPOINT")
    .default("https://api.mainnet-beta.solana.com")
);

fundCommand.action(fundFeePayers);

program.addCommand(fundCommand);

program.parseAsync().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
