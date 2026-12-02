import { SOL } from "@audius/fixed-decimal";
import {
  ComputeBudgetProgram,
  Connection,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
  type Keypair,
  type PublicKey,
} from "@solana/web3.js";
import pino from "pino";

const logger = pino();

/**
 * Creates, sends, and confirms transfer transaction
 */
const transfer = async (
  connection: Connection,
  {
    from,
    to,
    amount,
  }: {
    from: Keypair;
    to: PublicKey;
    amount: bigint;
  }
) => {
  const transferInstruction = SystemProgram.transfer({
    fromPubkey: from.publicKey,
    toPubkey: to,
    lamports: amount,
  });
  const computeBudgetLimit = ComputeBudgetProgram.setComputeUnitLimit({
    units: 50000,
  });
  const computBudgetPrice = ComputeBudgetProgram.setComputeUnitPrice({
    microLamports: 100,
  });
  const { blockhash, lastValidBlockHeight } =
    await connection.getLatestBlockhash();
  const message = new TransactionMessage({
    payerKey: from.publicKey,
    recentBlockhash: blockhash,
    instructions: [transferInstruction, computeBudgetLimit, computBudgetPrice],
  });
  const transaction = new VersionedTransaction(message.compileToV0Message());
  transaction.sign([from]);
  const res = await connection.simulateTransaction(transaction, {
    replaceRecentBlockhash: true,
  });
  if (res.value.err) {
    throw new Error(String(res.value.err));
  }
  const signature = await connection.sendTransaction(transaction, {
    skipPreflight: true,
  });

  await connection.confirmTransaction({
    lastValidBlockHeight,
    blockhash,
    signature,
  });
  return signature;
};

/**
 * Gets the SOL balance for a list of public keys.
 * Returns a map of public key to balance (in SOL as a string)
 */
const getBalances = async (connection: Connection, publicKeys: PublicKey[]) =>
  (
    await Promise.all(
      publicKeys.map(async (publicKey) => connection.getBalance(publicKey))
    )
  ).reduce(
    (prev, cur, i) => ({
      ...prev,
      [publicKeys[i].toBase58()]: SOL(BigInt(cur)).toString(),
    }),
    {} as Record<string, string>
  );

/**
 * Ensures all fee payers are funded to the target amount
 */
export const fundFeePayers = async ({
  url,
  feePayerAddresses: feePayers,
  keypair: funderKeypair,
  target,
}: {
  url: string;
  target: bigint;
  keypair: Keypair;
  feePayerAddresses: PublicKey[];
}) => {
  logger.info(
    {
      url,
      target,
      funder: funderKeypair.publicKey.toBase58(),
      feePayers,
    },
    "Starting fund script..."
  );
  const connection = new Connection(url, "confirmed");
  const targetLamports = SOL(target).value;
  const funderBalance = await connection.getBalance(funderKeypair.publicKey);
  logger.info(
    {
      funder: funderKeypair.publicKey.toBase58(),
      balance: SOL(BigInt(funderBalance)).toLocaleString(),
    },
    `Funder balance: ${SOL(BigInt(funderBalance)).toLocaleString()} SOL`
  );

  const balances = await getBalances(connection, feePayers);
  logger.info(balances, "Got fee payer balances");
  let needed = 0;
  let funded = 0;
  let failed = 0;
  for (const feePayer of feePayers) {
    const balanceLamports = SOL(balances[feePayer.toBase58()]).value;
    const difference =
      targetLamports - balanceLamports > BigInt(0)
        ? targetLamports - balanceLamports
        : BigInt(0);
    // 0.1 SOL
    if (difference > BigInt(100000000)) {
      needed++;
      logger.info(
        {
          feePayer,
          balance: SOL(balanceLamports).toLocaleString(),
          target,
          difference: SOL(difference).toLocaleString(),
        },
        `Funding ${feePayer} with ${SOL(difference).toLocaleString()} SOL...`
      );
      try {
        const signature = await transfer(connection, {
          from: funderKeypair,
          to: feePayer,
          amount: difference,
        });
        logger.debug(
          {
            signature,
            feePayer,
            amount: SOL(difference).toLocaleString(),
          },
          `Sucessfully funded fee payer.`
        );
        funded++;
      } catch (e) {
        logger.error(e, `Failed to fund fee payer ${feePayer}.`);
        failed++;
      }
    } else {
      logger.debug(
        {
          feePayer,
          balance: SOL(balanceLamports).toLocaleString(),
          target,
          difference: SOL(difference).toLocaleString(),
        },
        `Fee payer ${feePayer} has enough funds`
      );
    }
  }

  logger.info(
    {
      needed,
      funded,
      failed,
    },
    "Done."
  );
  if (failed > 0) {
    throw new Error(`Failed to fund ${failed} of ${needed} fee payers`);
  }
};
