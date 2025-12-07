
import {
    TOKEN_PROGRAM_ID,
    SPL_ACCOUNT_LAYOUT
} from '@raydium-io/raydium-sdk';
import {
    VersionedTransaction,
    PublicKey,
    SystemProgram,
    LAMPORTS_PER_SOL,
    TransactionMessage
} from "@solana/web3.js"
import base58 from "bs58"
import axios from "axios"
import { JITO_TIMEOUT } from "./consts"

export const sleep = async (count) => {
    setTimeout(() => { }, count);
}


export async function getWalletTokenAccounts(connection, wallet) {
    const walletTokenAccount = await connection.getTokenAccountsByOwner(wallet, {
        programId: TOKEN_PROGRAM_ID
    });
    return walletTokenAccount.value.map((i) => ({
        pubkey: i.pubkey,
        programId: i.account.owner,
        accountInfo: SPL_ACCOUNT_LAYOUT.decode(i.account.data),
    }));
};

export const sendTransaction = async (connection, walletCtx, transaction) => {
    if (walletCtx.publicKey === null || walletCtx.signTransaction === undefined)
        throw new Error("Invalid wallet!");

    try {
        transaction.feePayer = walletCtx.publicKey;
        const signedTx = await walletCtx.signTransaction(transaction);
        const rawTx = signedTx.serialize();

        // console.log('Sending transaction...');
        const txHash = await connection.sendRawTransaction(rawTx, {
            maxRetries: 0
        });
        return txHash;
    } catch (err) {
        console.error('sendTransaction err:', err);
        throw new Error(err.message);
    }
};

export const sendDevnet = async (connection, walletCtx, transaction) => {
    if (!transaction.recentBlockhash) {
        const blockhash = (await connection.getLatestBlockhash("finalized")).blockhash;
        transaction.recentBlockhash = blockhash;
    }

    try {
        const txHash = await sendTransaction(connection, walletCtx, transaction);
        if (txHash === null) {
            console.error('Transaction failed');
            return;
        }

        console.log('Confirming transaction...');
        let res = await connection.confirmTransaction(txHash);
        if (res.value.err)
            console.error('Transaction failed');
        else
            console.log('Transaction confirmed');
        return txHash;
    } catch (err) {
        console.error('send err:', err);
        throw new Error(err.message);
    }
};

export const sendMainnet = async (connection, walletCtx, transaction) => {
    if (!transaction.recentBlockhash) {
        const blockhash = (await connection.getLatestBlockhash("finalized")).blockhash;
        transaction.recentBlockhash = blockhash;
    }

    try {
        // add jito
        let txResults = null;
        let txArray = [];
        let tipTx = await getTipTransaction(connection, walletCtx.publicKey, 0.001);

        if (tipTx) {
            const signedTx = await walletCtx.signTransaction(tipTx);
            if (!signedTx || !(signedTx instanceof VersionedTransaction)) {
                console.log("Failed to sign transaction");
                return;
            }
            txArray.push(signedTx);

        }
        txArray.push(transaction);

        try {
            // send tx
            txResults = await sendJitoTransaction(txArray);
        } catch (e) {
            console.error("Error: ", e);
        }
        return txResults;
    } catch (err) {
        console.error('send err:', err);
        throw new Error(err.message);
    }
};


export async function sendJitoTransaction(transactions) {
    try {
        if (transactions.length === 0)
            return;

        console.log("Sending bundles...", transactions);
        let bundleIds = [];
        let txH = "";
        const rawTransactions = transactions.map(item => base58.encode(item.serialize()));
        console.log("raw transactions >> ", rawTransactions)
        const sendData = await axios.post(`https://mainnet.block-engine.jito.wtf/api/v1/bundles`,
            {
                jsonrpc: "2.0",
                id: 1,
                method: "sendBundle",
                params: [
                    rawTransactions
                ]
            },
            {
                headers: {
                    "Content-Type": "application/json",
                },
            }
        );
        console.log("send Data >> ", sendData)
        if (sendData && sendData.data && sendData.data.result) {
            console.log(sendData);
            bundleIds = [
                ...bundleIds,
                sendData.data.result,
            ];
        }

        console.log("Checking bundle's status...", bundleIds);
        if (bundleIds.length == 0) {
            console.log("Jito bundle failed")
            return;
        }
        const sentTime = Date.now();
        while (Date.now() - sentTime < JITO_TIMEOUT) {
            try {
                const { data } = await axios.post("https://mainnet.block-engine.jito.wtf/api/v1/bundles",
                    {
                        jsonrpc: "2.0",
                        id: 1,
                        method: "getBundleStatuses",
                        params: [
                            bundleIds
                        ],
                    },
                    {
                        headers: {
                            "Content-Type": "application/json",
                        },
                    }
                );
                if (data) {
                    const bundleStatuses = data.result.value;
                    console.log("Bundle Statuses:", bundleStatuses);
                    let success = true;
                    for (let i = 0; i < bundleIds.length; i++) {
                        const matched = bundleStatuses.find(item => item && item.bundle_id === bundleIds[i]);
                        if (!matched || matched.confirmation_status !== "finalized") {
                            success = false;
                            break;
                        }
                    }
                    if (success) {
                        return base58.encode(transactions[1].signatures[0]);
                    }
                }
            }
            catch (err) {
                console.log(err);
            }

            await sleep(1000);
        }
    }
    catch (err) {
        console.log(err);
    }
    return false;
}


export async function getTipTransaction(connection, ownerPubkey, tip) {
    try {
        const tipAccount = new PublicKey("ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49");

        const instructions = [
            SystemProgram.transfer({
                fromPubkey: ownerPubkey,
                toPubkey: tipAccount,
                lamports: LAMPORTS_PER_SOL * tip,
            })
        ];
        const recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
        const messageV0 = new TransactionMessage({
            payerKey: ownerPubkey,
            recentBlockhash,
            instructions,
        }).compileToV0Message();

        return new VersionedTransaction(messageV0);
    }
    catch (err) {
        console.log(err);
    }
    return null;
}