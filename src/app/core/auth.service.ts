import { Injectable, inject } from '@angular/core';
import { Auth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, user, updateProfile } from '@angular/fire/auth';
import { Database, ref, set, listVal, onValue, onDisconnect, push, update } from '@angular/fire/database';
import { Storage, ref as sRef, uploadBytes, getDownloadURL } from '@angular/fire/storage';
import { from, map, Observable } from 'rxjs';
import { toSignal } from '@angular/core/rxjs-interop';

@Injectable({
    providedIn: 'root'
})
export class AuthService {
    private auth = inject(Auth);
    private db = inject(Database);
    private storage = inject(Storage);
    user$ = user(this.auth);
    currentUser = toSignal(this.user$);

    private async syncUserToDb(user: any, name?: string) {
        if (!user) return;
        const userRef = ref(this.db, `users/${user.uid}`);
        const statusRef = ref(this.db, `users/${user.uid}/status`);
        const lastSeenRef = ref(this.db, `users/${user.uid}/lastSeen`);

        const data = {
            id: user.uid,
            name: name || user.displayName || 'Anonymous',
            email: user.email,
            avatar: user.photoURL || `https://api.dicebear.com/7.x/initials/svg?seed=${name || user.email}`,
            status: 'online',
            lastSeen: Date.now()
        };

        await update(userRef, data);

        const connectedRef = ref(this.db, '.info/connected');
        onValue(connectedRef, (snap) => {
            if (snap.val() === true) {
                onDisconnect(statusRef).set('offline');
                onDisconnect(lastSeenRef).set(Date.now());
                set(statusRef, 'online');
            }
        });
    }

    async updateProfilePicture(file: File): Promise<string> {
        const user = this.auth.currentUser;
        if (!user) throw new Error('Not authenticated');

        const path = `avatars/${user.uid}_${Date.now()}`;
        const avatarRef = sRef(this.storage, path);

        await uploadBytes(avatarRef, file);
        const url = await getDownloadURL(avatarRef);

        await updateProfile(user, { photoURL: url });
        await update(ref(this.db, `users/${user.uid}`), { avatar: url });

        return url;
    }

    signUp(email: string, password: string, name: string) {
        return from(
            createUserWithEmailAndPassword(this.auth, email, password)
                .then(async result => {
                    await updateProfile(result.user, { displayName: name });
                    await this.syncUserToDb(result.user, name);
                    return result;
                })
        );
    }

    login(email: string, password: string) {
        return from(signInWithEmailAndPassword(this.auth, email, password).then(async result => {
            await this.syncUserToDb(result.user);
            return result;
        }));
    }

    logout() {
        const currentUser = this.auth.currentUser;
        if (currentUser) {
            const userRef = ref(this.db, `users/${currentUser.uid}/status`);
            set(userRef, 'offline');
        }
        return from(signOut(this.auth));
    }

    getUsers(): Observable<any[]> {
        const usersRef = ref(this.db, 'users');
        return listVal(usersRef);
    }

    sendMessage(recipientId: string, text: string) {
        const sender = this.auth.currentUser;
        if (!sender) return;

        const chatId = this.getChatId(sender.uid, recipientId);
        const messagesRef = ref(this.db, `messages/${chatId}`);

        return push(messagesRef, {
            id: Date.now(),
            text,
            senderId: sender.uid,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            status: 'sent',
            timestamp: Date.now()
        });
    }

    getMessages(recipientId: string): Observable<any[]> {
        const sender = this.auth.currentUser;
        if (!sender) return from([]);

        const chatId = this.getChatId(sender.uid, recipientId);
        const messagesRef = ref(this.db, `messages/${chatId}`);
        return listVal(messagesRef, { keyField: 'key' });
    }

    private getChatId(uid1: string, uid2: string): string {
        return [uid1, uid2].sort().join('_');
    }

    // --- Call Signaling ---
    startCall(receiverId: string, type: 'voice' | 'video') {
        const sender = this.auth.currentUser;
        if (!sender) return;

        const callRef = ref(this.db, `calls/${receiverId}`);
        return set(callRef, {
            callerId: sender.uid,
            callerName: sender.displayName || 'Anonymous',
            callerAvatar: sender.photoURL || `https://api.dicebear.com/7.x/initials/svg?seed=${sender.uid}`,
            type,
            status: 'ringing',
            timestamp: Date.now()
        });
    }

    async updateCallStatus(targetId: string, status: 'ringing' | 'accepted' | 'ended') {
        const callRef = ref(this.db, `calls/${targetId}`);
        return update(callRef, { status });
    }

    listenForCalls(specificUid?: string): Observable<any> {
        return new Observable(observer => {
            const uid = specificUid || this.auth.currentUser?.uid;
            if (!uid) {
                observer.next(null);
                return;
            }
            const callRef = ref(this.db, `calls/${uid}`);
            const unsubscribe = onValue(callRef, (snapshot) => {
                observer.next(snapshot.val());
            });
            return () => unsubscribe();
        });
    }

    sendSignal(recipientId: string, signalData: any) {
        const sender = this.auth.currentUser;
        if (!sender) return;
        const signalRef = ref(this.db, `signals/${recipientId}`);
        return set(signalRef, {
            fromId: sender.uid,
            data: JSON.stringify(signalData),
            timestamp: Date.now()
        });
    }

    listenForSignals(specificUid?: string): Observable<any> {
        return new Observable(observer => {
            const uid = specificUid || this.auth.currentUser?.uid;
            if (!uid) {
                observer.next(null);
                return;
            }
            const signalRef = ref(this.db, `signals/${uid}`);
            const unsubscribe = onValue(signalRef, (snapshot) => {
                observer.next(snapshot.val());
            });
            return () => unsubscribe();
        });
    }

    clearSignal(uid: string) {
        const signalRef = ref(this.db, `signals/${uid}`);
        return set(signalRef, null);
    }

    async endCallSignaling(targetId: string) {
        const currentUser = this.auth.currentUser;
        if (!currentUser) return;
        await set(ref(this.db, `calls/${targetId}`), null);
        await set(ref(this.db, `signals/${targetId}`), null);
        await set(ref(this.db, `calls/${currentUser.uid}`), null);
        await set(ref(this.db, `signals/${currentUser.uid}`), null);
    }

    reactToMessage(recipientId: string, messageKey: string, emoji: string) {
        const currentUser = this.auth.currentUser;
        if (!currentUser) return;
        const chatId = this.getChatId(currentUser.uid, recipientId);
        const reactionRef = ref(this.db, `messages/${chatId}/${messageKey}/reactions/${currentUser.uid}`);
        return set(reactionRef, emoji);
    }

    markMessageAsRead(recipientId: string, messageKey: string) {
        const currentUser = this.auth.currentUser;
        if (!currentUser) return;
        const chatId = this.getChatId(currentUser.uid, recipientId);
        const statusRef = ref(this.db, `messages/${chatId}/${messageKey}/status`);
        return set(statusRef, 'read');
    }
}
