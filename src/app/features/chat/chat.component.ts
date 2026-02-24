import { Component, signal, computed, effect, ElementRef, ViewChild, ChangeDetectionStrategy, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { Router } from '@angular/router';
// @ts-ignore
import * as SimplePeer from 'simple-peer';
import { Buffer } from 'buffer';
import * as EventEmitter from 'events';
import * as stream from 'stream-browserify';

const Peer = (SimplePeer as any).default || SimplePeer;
(window as any).Buffer = Buffer;
(window as any).EventEmitter = EventEmitter;
(window as any).stream = stream;

// --- Interfaces ---
interface Contact {
  id: string;
  name: string;
  avatar: string;
  status: 'online' | 'offline';
  lastMessage: string;
  time: string;
  unread: number;
  isGroup?: boolean;
}

interface FileData {
  name: string;
  type: string;
  size: string;
  url?: string;
}

interface Message {
  key?: string;
  id: number;
  text?: string;
  sender: 'me' | 'them';
  senderId?: string;
  time: string;
  status: 'sent' | 'delivered' | 'read';
  file?: FileData;
  reactions?: Record<string, string>;
}

interface UserStatus {
  id: string;
  userName: string;
  userAvatar: string;
  image?: string;
  text?: string;
  time: string;
  isMe?: boolean;
}

type CallType = 'voice' | 'video' | null;

@Component({
  selector: 'app-chat',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex h-screen w-full bg-[#09090b] text-slate-200 overflow-hidden font-inter relative selection:bg-violet-500/30">
      
      <!-- Ambient Background Glows -->
      <div class="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] rounded-full bg-violet-600/20 blur-[120px] pointer-events-none"></div>
      <div class="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] rounded-full bg-fuchsia-600/10 blur-[120px] pointer-events-none"></div>

      <!-- Status Viewer Overlay -->
      @if (viewingStatus()) {
        <div class="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black/95 animate-in fade-in duration-300 backdrop-blur-xl">
          <div class="relative w-full max-w-lg h-[85vh] flex flex-col bg-slate-900 rounded-[2rem] overflow-hidden shadow-2xl border border-white/10 mx-4 shadow-violet-900/20">
            <!-- Progress Bars -->
            <div class="absolute top-4 left-4 right-4 z-20 flex gap-1">
              <div class="h-1 flex-1 bg-white/20 rounded-full overflow-hidden">
                <div class="h-full bg-white animate-status-progress"></div>
              </div>
            </div>

            <!-- Viewer Header -->
            <div class="absolute top-8 left-4 right-4 z-20 flex items-center justify-between">
              <div class="flex items-center gap-3">
                <img [src]="viewingStatus()?.userAvatar" class="w-10 h-10 rounded-full border border-white/20 shadow-lg" />
                <div>
                  <h4 class="text-white font-bold text-sm drop-shadow-md">{{viewingStatus()?.userName}}</h4>
                  <p class="text-white/80 text-[10px] drop-shadow-md">{{viewingStatus()?.time}}</p>
                </div>
              </div>
              <button (click)="closeStatusViewer()" class="p-2 bg-black/20 hover:bg-black/40 text-white rounded-full backdrop-blur-md transition-all border border-white/10">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
              </button>
            </div>

            <!-- Content -->
            <div class="flex-1 relative flex items-center justify-center bg-slate-950">
              @if (viewingStatus()?.image) {
                <img [src]="viewingStatus()?.image" class="w-full h-full object-contain" />
              } @else {
                <div class="p-12 text-center">
                  <p class="text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-br from-white to-white/60 leading-relaxed">{{viewingStatus()?.text}}</p>
                </div>
              }

              <!-- Text Overlay if image exists -->
              @if (viewingStatus()?.image && viewingStatus()?.text) {
                <div class="absolute bottom-0 left-0 right-0 p-8 pt-24 bg-gradient-to-t from-black via-black/80 to-transparent">
                  <p class="text-white text-center font-medium text-lg">{{viewingStatus()?.text}}</p>
                </div>
              }
            </div>
          </div>
        </div>
      }

      <!-- Call Overlay -->
      @if (activeCallType()) {
        <div class="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 animate-in fade-in duration-500 overflow-hidden backdrop-blur-2xl">
          @if (activeCallType() === 'video') {
            <div class="absolute inset-0 z-0 bg-slate-950">
              <div class="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/60 z-10 pointer-events-none"></div>
              
              <!-- Remote Video -->
              <video #remoteVideo autoplay playsinline class="w-full h-full object-cover"></video>
              
              <!-- Local Video (Self View) -->
              <div class="absolute top-8 right-8 w-32 h-44 md:w-48 md:h-64 rounded-2xl overflow-hidden border border-white/20 shadow-2xl z-20 bg-slate-900 group">
                <video #localVideo autoplay playsinline muted class="w-full h-full object-cover mirror"></video>
                <div class="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <span class="text-[10px] text-white/80 font-medium uppercase tracking-wider bg-black/40 px-2 py-1 rounded">You</span>
                </div>
              </div>
            </div>
          }
          <div class="relative z-10 flex flex-col items-center gap-8 w-full h-full py-12 px-6">
            @if (activeCallType() === 'voice') {
              <div class="flex flex-col items-center gap-6 text-center mt-auto">
                <div class="relative">
                  <div class="absolute inset-0 rounded-full bg-violet-500/20 animate-ping"></div>
                  <img [src]="activeContact()?.avatar" alt="" class="w-32 h-32 rounded-full border-4 border-slate-800 relative z-10 shadow-2xl shadow-violet-900/40" />
                </div>
                <h2 class="text-3xl font-bold text-white">{{activeContact()?.name}}</h2>
                <p class="text-violet-400 font-medium tracking-widest uppercase text-xs">Voice Call</p>
                <p class="text-slate-300 text-lg tabular-nums font-mono">{{callTimer()}}</p>
              </div>
            } @else if (activeCallType() === 'video') {
               <div class="absolute top-12 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 text-center pointer-events-none">
                 <h2 class="text-2xl font-bold text-white drop-shadow-lg">{{activeContact()?.name}}</h2>
                 <p class="text-white/80 text-sm tabular-nums font-mono bg-black/20 backdrop-blur-md px-4 py-1 rounded-full border border-white/5">{{callTimer()}}</p>
               </div>
            }
            <div class="mt-auto flex items-center gap-6 md:gap-8 pb-8">
              @if (callTimer() === 'Incoming Call...') {
                <button (click)="acceptCall()" class="p-6 rounded-full bg-emerald-500/90 text-white hover:bg-emerald-500 shadow-xl shadow-emerald-900/50 transition-all hover:scale-110 active:scale-95 group backdrop-blur-md">
                   <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="group-hover:scale-110 transition-transform"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                </button>
              }
              <button (click)="endCall()" class="p-6 rounded-full bg-red-500/90 text-white hover:bg-red-500 shadow-xl shadow-red-900/50 transition-all hover:scale-110 active:scale-95 group backdrop-blur-md">
                <svg class="group-hover:rotate-[135deg] transition-transform duration-300" xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91"/></svg>
              </button>
            </div>
          </div>
        </div>
      }

      <audio #remoteAudio autoplay class="hidden"></audio>
      <style>
        .mirror { transform: scaleX(-1); }
      </style>

      <!-- Add Status Modal -->
      @if (showAddStatusModal()) {
        <div class="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-in fade-in duration-200">
          <div class="bg-slate-900 border border-white/10 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div class="p-6 border-b border-white/5 flex items-center justify-between">
              <h3 class="text-lg font-bold text-white">Add New Status</h3>
              <button (click)="closeStatusModal()" class="p-2 hover:bg-white/10 rounded-full transition-colors text-slate-400 hover:text-white"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
            </div>
            <div class="p-6 space-y-5">
              <!-- Image Preview -->
              <div class="aspect-square rounded-2xl bg-slate-950/50 border-2 border-dashed border-white/10 flex items-center justify-center overflow-hidden group relative">
                @if (tempStatusImage()) {
                  <img [src]="tempStatusImage()" class="w-full h-full object-cover" />
                  <button (click)="tempStatusImage.set('')" class="absolute top-3 right-3 p-2 bg-black/60 text-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-md hover:bg-black/80">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                  </button>
                } @else {
                  <label class="cursor-pointer flex flex-col items-center gap-3 text-slate-500 hover:text-violet-400 transition-colors w-full h-full justify-center">
                    <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>
                    <span class="text-sm font-medium">Click to upload photo</span>
                    <input type="file" class="hidden" accept="image/*" (change)="onStatusImageSelected($event)" />
                  </label>
                }
              </div>
              <!-- Text Caption -->
              <div class="space-y-2">
                <label class="text-xs font-bold text-slate-500 uppercase tracking-wider">Caption</label>
                <textarea 
                  [ngModel]="tempStatusText()"
                  (ngModelChange)="tempStatusText.set($event)"
                  placeholder="What's on your mind?"
                  class="w-full p-4 bg-slate-950/50 border border-white/10 rounded-2xl text-sm focus:ring-2 focus:ring-violet-500/50 focus:border-violet-500/50 min-h-[100px] resize-none outline-none text-white placeholder-slate-600 transition-all"
                ></textarea>
              </div>
            </div>
            <div class="p-6 bg-slate-950/30 flex gap-3 border-t border-white/5">
              <button (click)="closeStatusModal()" class="flex-1 py-3 text-sm font-bold text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-xl transition-all border border-white/5">Cancel</button>
              <button 
                (click)="postStatus()"
                [disabled]="!tempStatusImage() && !tempStatusText()"
                class="flex-1 py-3 text-sm font-bold bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white rounded-xl shadow-lg shadow-violet-900/30 hover:shadow-violet-900/50 disabled:opacity-50 disabled:cursor-not-allowed transition-all">
                Post Status
              </button>
            </div>
          </div>
        </div>
      }

      <!-- Sidebar -->
      <aside [ngClass]="isSidebarOpen() ? 'w-80 translate-x-0' : 'w-0 -translate-x-full md:w-20 md:translate-x-0'"
             class="fixed md:relative z-30 h-full bg-slate-900/40 backdrop-blur-2xl border-r border-white/5 transition-all duration-300 ease-in-out shrink-0">
        <div class="flex flex-col h-full overflow-hidden">
          
          <!-- Profile Header -->
          <div class="p-4 border-b border-white/5 flex items-center justify-between shrink-0">
            <div class="flex items-center gap-3" [ngClass]="{'md:justify-center w-full': !isSidebarOpen()}">
              <div class="relative group cursor-pointer" (click)="profileInput.click()">
                <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-600 to-fuchsia-600 flex items-center justify-center text-white font-bold shrink-0 shadow-lg shadow-violet-900/20 overflow-hidden border border-white/10 group-hover:border-white/30 transition-all">
                  @if (myProfile().avatar) {
                    <img [src]="myProfile().avatar" class="w-full h-full object-cover" />
                  } @else {
                    JD
                  }
                  <div class="absolute inset-0 bg-black/60 items-center justify-center hidden group-hover:flex backdrop-blur-sm">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="text-white"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>
                  </div>
                </div>
                <input type="file" #profileInput class="hidden" accept="image/*" (change)="onProfilePictureSelected($event)" />
              </div>
              @if (isSidebarOpen()) {
                <div>
                  <h2 class="font-semibold text-sm text-slate-200">{{myProfile().name}}</h2>
                  <div class="flex items-center gap-1.5 mt-0.5">
                    <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]"></span>
                    <p class="text-[10px] text-slate-400 font-medium">Online</p>
                  </div>
                </div>
              }
            </div>
            @if (isSidebarOpen()) {
              <div class="flex items-center gap-2">
                <button (click)="logout()" class="p-2 hover:bg-red-500/10 rounded-xl text-slate-400 hover:text-red-400 transition-all group" title="Logout">
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="group-hover:translate-x-0.5 transition-transform"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/></svg>
                </button>
                <button class="p-2 hover:bg-white/10 rounded-xl text-slate-400 hover:text-slate-200 transition-all"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg></button>
              </div>
            }
          </div>

          <!-- Stories / Status Horizontal Bar -->
          @if (isSidebarOpen()) {
            <div class="py-4 border-b border-white/5 shrink-0 overflow-hidden">
              <div class="px-5 mb-3 flex justify-between items-center">
                <span class="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Stories</span>
              </div>
              <div class="flex gap-4 px-5 overflow-x-auto no-scrollbar pb-1">
                <!-- My Status -->
                <div class="flex flex-col items-center gap-1.5 shrink-0 cursor-pointer group" (click)="openStatusModal()">
                  <div class="relative">
                    <div class="w-14 h-14 rounded-full border-2 border-slate-700 p-0.5 transition-all group-hover:scale-105 group-hover:border-slate-500">
                      <div class="w-full h-full rounded-full bg-slate-800 overflow-hidden">
                        @if (myProfile().avatar) {
                          <img [src]="myProfile().avatar" class="w-full h-full object-cover opacity-80" />
                        } @else {
                          <div class="w-full h-full flex items-center justify-center bg-slate-800 text-slate-400 font-bold">JD</div>
                        }
                      </div>
                    </div>
                    <div class="absolute bottom-0 right-0 w-5 h-5 bg-violet-600 rounded-full border-2 border-[#09090b] flex items-center justify-center text-white shadow-sm">
                      <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>
                    </div>
                  </div>
                  <span class="text-[10px] font-medium text-slate-400 group-hover:text-slate-300">Add Story</span>
                </div>

                <!-- Contact Statuses -->
                @for (status of statuses(); track status.id) {
                  <div class="flex flex-col items-center gap-1.5 shrink-0 cursor-pointer group" (click)="openStatusViewer(status)">
                    <div class="w-14 h-14 rounded-full border-2 border-violet-500 p-0.5 transition-transform group-hover:scale-105 shadow-[0_0_10px_rgba(139,92,246,0.3)]">
                      <div class="w-full h-full rounded-full bg-slate-800 overflow-hidden">
                        <img [src]="status.userAvatar" class="w-full h-full object-cover" />
                      </div>
                    </div>
                    <span class="text-[10px] font-medium text-slate-300 w-14 text-center truncate">{{status.userName}}</span>
                  </div>
                }
              </div>
            </div>
          }

          <!-- Search -->
          @if (isSidebarOpen()) {
            <div class="px-4 py-3 border-b border-white/5 shrink-0">
              <div class="relative group">
                <svg class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-violet-400 transition-colors" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
                <input 
                  type="text"
                  placeholder="Search messages..."
                  class="w-full pl-10 pr-4 py-2 bg-black/20 border border-white/5 rounded-xl text-sm text-slate-200 placeholder-slate-500 focus:ring-1 focus:ring-violet-500 focus:border-violet-500 transition-all outline-none"
                  [ngModel]="searchQuery()"
                  (ngModelChange)="searchQuery.set($event)"
                  name="searchField"
                />
              </div>
            </div>
          }

          <!-- Contact List -->
          <div class="flex-1 overflow-y-auto py-2 custom-scrollbar">
            @if (filteredContacts().length > 0) {
              @for (contact of filteredContacts(); track contact.id) {
                <button
                  (click)="selectContact(contact.id)"
                  class="w-full flex items-center gap-3 px-4 py-3 transition-all outline-none"
                  [ngClass]="{
                    'bg-white/5 border-l-2 border-violet-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]': activeContactId() === contact.id,
                    'border-l-2 border-transparent hover:bg-white/[0.02]': activeContactId() !== contact.id,
                    'md:justify-center px-0': !isSidebarOpen()
                  }">
                  <div class="relative shrink-0">
                    <img [src]="contact.avatar" [alt]="contact.name" class="w-12 h-12 rounded-xl bg-slate-800 border border-white/5 object-cover" />
                    <div class="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-[#09090b]"
                         [ngClass]="contact.status === 'online' ? 'bg-emerald-400' : 'bg-slate-500'">
                    </div>
                  </div>
                  @if (isSidebarOpen()) {
                    <div class="flex-1 text-left min-w-0">
                      <div class="flex justify-between items-baseline mb-1">
                        <h3 class="font-semibold text-sm text-slate-200 truncate pr-2"
                            [ngClass]="{'text-violet-400': activeContactId() === contact.id}">
                          {{contact.name}}
                        </h3>
                        <span class="text-[10px] text-slate-500 whitespace-nowrap font-medium">{{contact.time}}</span>
                      </div>
                      <div class="flex justify-between items-center">
                        <p class="text-xs text-slate-400 truncate pr-2"
                           [ngClass]="{'text-slate-300': activeContactId() === contact.id && contact.unread === 0, 'text-slate-200 font-medium': contact.unread > 0}">
                          {{contact.lastMessage}}
                        </p>
                        @if (contact.unread > 0) {
                          <span class="bg-violet-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-md min-w-[20px] text-center shadow-lg shadow-violet-900/50">
                            {{contact.unread}}
                          </span>
                        }
                      </div>
                    </div>
                  }
                </button>
              }
            } @else {
              <div class="px-4 py-12 flex flex-col items-center justify-center text-slate-500">
                <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="mb-3 opacity-50"><path d="M17 18a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2"/><rect width="18" height="18" x="3" y="4" rx="2"/><circle cx="12" cy="10" r="2"/><line x1="8" x2="8" y1="2" y2="4"/><line x1="16" x2="16" y1="2" y2="4"/></svg>
                <p class="text-xs font-medium">No contacts found</p>
              </div>
            }
          </div>
        </div>
      </aside>

      <!-- Main Chat Window -->
      <main class="flex-1 flex flex-col h-full relative z-10 bg-black/20 backdrop-blur-sm">
        
        <!-- Header -->
        <header class="h-[72px] flex items-center justify-between px-4 md:px-6 border-b border-white/5 shrink-0 bg-slate-900/50 backdrop-blur-2xl">
          <div class="flex items-center gap-4 overflow-hidden">
            <button (click)="toggleSidebar(true)" class="md:hidden p-2 -ml-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-xl transition-colors">
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/></svg>
            </button>
            <div class="flex items-center gap-3 truncate cursor-pointer group">
              <img [src]="activeContact()?.avatar" alt="" class="w-10 h-10 rounded-xl bg-slate-800 border border-white/5 object-cover group-hover:opacity-80 transition-opacity" />
              <div class="truncate">
                <h2 class="font-bold text-sm md:text-base text-slate-100 truncate leading-tight tracking-tight">{{activeContact()?.name}}</h2>
                <div class="flex items-center gap-1.5 mt-0.5">
                  <span class="w-1.5 h-1.5 rounded-full" [ngClass]="activeContact()?.status === 'online' ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.5)]' : 'bg-slate-500'"></span>
                  <p class="text-[11px] text-slate-400 font-medium">{{activeContact()?.status === 'online' ? 'Active now' : 'Last seen recently'}}</p>
                </div>
              </div>
            </div>
          </div>
          
          <div class="flex items-center gap-2 text-slate-400 shrink-0">
            <button (click)="startCall('voice')" class="p-2.5 hover:bg-white/10 hover:text-violet-400 rounded-xl transition-all hidden sm:block">
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
            </button>
            <button (click)="startCall('video')" class="p-2.5 hover:bg-white/10 hover:text-violet-400 rounded-xl transition-all hidden sm:block">
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 8-6 4 6 4V8Z"/><rect width="14" height="12" x="2" y="6" rx="2" ry="2"/></svg>
            </button>
            <div class="w-px h-6 bg-white/10 mx-1 hidden sm:block"></div>
            <button class="p-2.5 hover:bg-white/10 hover:text-white rounded-xl transition-all">
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>
            </button>
          </div>
        </header>

        <!-- Messages Body -->
        <div #scrollContainer class="flex-1 overflow-y-auto p-4 md:p-6 scroll-smooth">
          <div class="max-w-4xl mx-auto space-y-6 flex flex-col pb-4">
            
            <!-- Date Separator -->
            <div class="flex justify-center my-6">
              <span class="bg-slate-900/60 backdrop-blur-md border border-white/5 text-slate-400 text-[10px] font-medium px-4 py-1.5 rounded-full shadow-sm uppercase tracking-widest">
                Today, Sep 24
              </span>
            </div>

            @for (msg of activeMessages(); track msg.id) {
              <div class="flex animate-message" [ngClass]="msg.sender === 'me' ? 'justify-end' : 'justify-start'">
                <div class="max-w-[85%] md:max-w-[70%] group flex flex-col" [ngClass]="msg.sender === 'me' ? 'items-end' : 'items-start'">
                  
                  <div class="relative px-5 py-3.5 shadow-sm text-[15px] leading-relaxed backdrop-blur-md bg-slate-800/80 border border-white/10 text-slate-100 rounded-[1.25rem]"
                       [ngClass]="msg.sender === 'me' ? 'rounded-tr-sm shadow-black/20' : 'rounded-tl-sm shadow-black/20'">
                    
                    <!-- File Attachment -->
                    @if (msg.file) {
                      <div class="flex items-center gap-3 p-3 mb-3 rounded-xl border border-white/10 backdrop-blur-md transition-colors cursor-pointer bg-white/5 hover:bg-white/10">
                        <div class="p-2.5 bg-white/10 rounded-lg text-white backdrop-blur-md">
                           <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>
                        </div>
                        <div class="min-w-0 flex-1">
                          <p class="text-sm font-medium truncate">{{msg.file.name}}</p>
                          <p class="text-[11px] opacity-70 mt-0.5">{{msg.file.size}}</p>
                        </div>
                        <div class="p-2 opacity-50 group-hover:opacity-100 transition-opacity">
                          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
                        </div>
                      </div>
                    }

                    <!-- Text Content -->
                    @if (msg.text) {
                      <p class="whitespace-pre-wrap">{{msg.text}}</p>
                    }

                    <!-- Reactions -->
                    @if (msg.reactions && (msg.reactions | keyvalue).length > 0) {
                      <div class="absolute -bottom-2 flex gap-1 z-20" [ngClass]="msg.sender === 'me' ? 'right-0' : 'left-0'">
                        @for (reaction of msg.reactions | keyvalue; track reaction.key) {
                          <span class="bg-slate-900/90 border border-white/10 rounded-full px-1.5 py-0.5 text-[10px] shadow-lg backdrop-blur-md animate-in zoom-in-50">
                            {{reaction.value}}
                          </span>
                        }
                      </div>
                    }

                    <!-- Reaction Picker (On Hover) -->
                    <div class="absolute top-0 opacity-0 group-hover:opacity-100 transition-opacity z-30 flex gap-1 p-1 bg-slate-900/80 backdrop-blur-md rounded-full border border-white/10 shadow-xl"
                         [ngClass]="msg.sender === 'me' ? 'right-full mr-2' : 'left-full ml-2'">
                      @for (emoji of ['❤️', '👍', '🔥', '😂', '😮']; track emoji) {
                        <button (click)="reactToMessage(msg, emoji)" class="hover:scale-125 transition-transform p-1 text-sm">{{emoji}}</button>
                      }
                    </div>
                    
                    <!-- Meta info -->
                    <div class="flex items-center gap-1.5 mt-2 text-[10px] font-medium tracking-wide text-slate-400" 
                         [ngClass]="msg.sender === 'me' ? 'justify-end' : 'justify-start'">
                      <span>{{msg.time}}</span>
                      @if (msg.sender === 'me') {
                        @if (msg.status === 'read') {
                          <!-- Double Blue Ticks (Seen) -->
                          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="text-sky-400"><path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/></svg>
                        } @else if (msg.status === 'delivered') {
                          <!-- Double Gray Ticks (Delivered) -->
                          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="text-slate-500"><path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/></svg>
                        } @else {
                          <!-- Single Gray Tick (Sent) -->
                          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="text-slate-500 opacity-70"><path d="M20 6 9 17l-5-5"/></svg>
                        }
                      }
                    </div>
                  </div>
                </div>
              </div>
            }
          </div>
        </div>

        <!-- Input Footer -->
        <footer class="p-4 md:p-6 bg-transparent shrink-0">
          <div class="max-w-4xl mx-auto relative">
            <form (submit)="handleSendMessage($event)" class="flex items-end gap-3 bg-slate-800/60 backdrop-blur-2xl p-2 rounded-3xl border border-white/10 focus-within:border-violet-500/50 focus-within:ring-4 focus-within:ring-violet-500/10 transition-all shadow-lg">
              
              <!-- Attach Button -->
              <input type="file" #fileInput class="hidden" (change)="onFileSelected($event)" />
              <button type="button" (click)="fileInput.click()" class="p-3 text-slate-400 hover:text-white hover:bg-white/10 rounded-2xl transition-all shrink-0 mb-0.5 ml-1">
                <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.51a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
              </button>
              
              <!-- Input Field -->
              <textarea 
                placeholder="Message..."
                class="flex-1 bg-transparent border-none focus:ring-0 text-[15px] py-3.5 px-2 outline-none text-slate-200 placeholder-slate-500 resize-none min-h-[52px] max-h-[120px]"
                [ngModel]="inputText()"
                (ngModelChange)="inputText.set($event)"
                name="chatInput"
                rows="1"
                (keydown.enter)="handleEnter($event)"
              ></textarea>
              
              <!-- Emoji Button (Desktop) -->
              <div class="relative group">
                <button type="button" class="p-3 text-slate-400 hover:text-white hover:bg-white/10 rounded-2xl transition-all hidden sm:block shrink-0 mb-0.5" (click)="showEmojiPicker.set(!showEmojiPicker())">
                  <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/></svg>
                </button>
                @if (showEmojiPicker()) {
                  <div class="absolute bottom-full right-0 mb-4 p-3 bg-slate-900/90 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl flex gap-2 animate-in slide-in-from-bottom-2 duration-200 z-50">
                    @for (e of ['❤️', '👍', '🔥', '😂', '😮', '🙌', '✨', '💻']; track e) {
                      <button type="button" (click)="addEmoji(e)" class="p-2 hover:bg-white/10 rounded-xl transition-all text-xl">{{e}}</button>
                    }
                  </div>
                }
              </div>

              <!-- Send Button -->
              <button 
                type="submit"
                [disabled]="!inputText().trim()"
                class="p-3.5 rounded-2xl shrink-0 mb-0.5 mr-0.5 transition-all"
                [ngClass]="inputText().trim() ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white shadow-lg shadow-violet-900/30 hover:shadow-violet-900/50' : 'bg-white/5 text-slate-500 cursor-not-allowed'">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="translate-x-[-1px] translate-y-[1px]"><line x1="22" x2="11" y1="2" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
              </button>
            </form>
            <p class="text-center text-[10px] text-slate-500 mt-3 font-medium">End-to-end encrypted. Secured by Protocol.</p>
          </div>
        </footer>
      </main>
    </div>
  `,
  styles: [`
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
    
    :host { 
      display: block; 
      height: 100vh; 
      font-family: 'Inter', sans-serif;
      background-color: #09090b; 
    }
    
    .font-inter { font-family: 'Inter', sans-serif; }
    
    .custom-scrollbar::-webkit-scrollbar { width: 5px; }
    .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
    .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 10px; }
    .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.2); }
    
    .no-scrollbar::-webkit-scrollbar { display: none; }
    .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
    
    .animate-message { animation: messageSlideUp 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
    
    @keyframes messageSlideUp {
      from { opacity: 0; transform: translateY(16px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }

    .animate-status-progress {
      animation: statusProgress 5s linear forwards;
    }

    @keyframes statusProgress {
      from { width: 0; }
      to { width: 100%; }
    }

    /* Override input placeholder color slightly for dark theme */
    ::placeholder { color: #64748b; }
  `]
})
export class ChatComponent implements OnDestroy {
  @ViewChild('scrollContainer') private scrollContainer!: ElementRef;
  @ViewChild('remoteVideo') remoteVideo!: ElementRef<HTMLVideoElement>;
  @ViewChild('localVideo') localVideo!: ElementRef<HTMLVideoElement>;
  private authService = inject(AuthService);
  private router = inject(Router);

  private peer = signal<any>(null);
  private localStream?: MediaStream;
  private processedSignalIds = new Set<number>();
  private callSub = signal<any>(null);
  private globalMsgSubs: any[] = [];

  // --- Profile & Status Signals ---
  myProfile = signal({
    name: 'Guest User',
    avatar: '' as string
  });

  statuses = signal<UserStatus[]>([
    { id: '101', userName: 'Sarah Wilson', userAvatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=Sarah', text: 'Coffee time!', image: 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&q=80&w=1000', time: '10m ago' },
    { id: '102', userName: 'James Rod', userAvatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=James', text: 'Working on the new glassmorphic UI design patterns.', time: '1h ago' }
  ]);

  showAddStatusModal = signal(false);
  viewingStatus = signal<UserStatus | null>(null);
  tempStatusImage = signal('');
  tempStatusText = signal('');
  private statusTimeout?: any;

  // --- Chat Signals ---
  contacts = signal<Contact[]>([]);

  messages = signal<Record<string, Message[]>>({
    "1": [
      { id: 101, text: "Hey! How's the new dark UI coming along?", sender: 'them', time: '10:20 AM', status: 'read' },
      { id: 102, text: "It's going incredibly well! The new glassmorphism theme looks super sleek.", sender: 'me', time: '10:22 AM', status: 'read' },
      { id: 103, text: "That's fantastic. Cannot wait to see the preview.", sender: 'them', time: '10:24 AM', status: 'read' },
    ]
  });

  activeContactId = signal<any>(null);
  inputText = signal<string>('');
  searchQuery = signal<string>('');
  isSidebarOpen = signal<boolean>(true);
  isMobile = signal<boolean>(false);
  showEmojiPicker = signal(false);

  activeCallType = signal<CallType>(null);
  callTimer = signal<string>('Calling...');
  private callInterval?: any;
  private secondsElapsed = 0;
  private lastMessageCount = 0;

  activeContact = computed(() => this.contacts().find(c => c.id === this.activeContactId()));
  activeMessages = computed(() => this.messages()[this.activeContactId()] || []);

  filteredContacts = computed(() => {
    const query = this.searchQuery().toLowerCase();
    const currentUser = this.authService.currentUser();
    const allMessages = this.messages();

    const list = this.contacts()
      .filter(c => c.id !== currentUser?.uid)
      .map(contact => {
        // Calculate real unread count from messages
        const contactMessages = allMessages[contact.id] || [];
        const unreadCount = contactMessages.filter(m => m.sender === 'them' && m.status !== 'read').length;

        // Get last message text and time
        const lastMsg = contactMessages[contactMessages.length - 1];

        return {
          ...contact,
          unread: unreadCount,
          lastMessage: lastMsg?.text || contact.lastMessage,
          time: lastMsg?.time || contact.time
        };
      });

    if (!query) return list;
    return list.filter(c => c.name.toLowerCase().includes(query));
  });

  constructor() {
    this.authService.user$.subscribe(user => {
      if (user) {
        this.myProfile.set({
          name: user.displayName || user.email || 'Anonymous',
          avatar: user.photoURL || `https://api.dicebear.com/7.x/initials/svg?seed=${user.displayName || user.email}`
        });
      }
    });

    this.authService.getUsers().subscribe(users => {
      this.contacts.set(users.map(u => ({
        id: u.id,
        name: u.name,
        avatar: u.avatar,
        status: u.status,
        lastMessage: u.status === 'online' ? 'Active now' : 'Last seen recently',
        time: '',
        unread: 0
      })));

      // Initialize global listeners for unread counts
      const currentUser = this.authService.currentUser();
      if (currentUser) {
        // Clear old ones if any
        this.globalMsgSubs.forEach(s => s.unsubscribe());
        this.globalMsgSubs = [];

        users.forEach(u => {
          if (u.id !== currentUser.uid) {
            const sub = this.authService.getMessages(u.id).subscribe(msgs => {
              const formattedMsgs = msgs.map(m => ({
                ...m,
                sender: m.senderId === currentUser.uid ? 'me' : 'them',
                // Map the Firebase key to the message object if needed for the status effect
                key: m.key || (m as any).id?.toString()
              }));
              this.messages.update(prev => ({ ...prev, [u.id]: formattedMsgs }));
            });
            this.globalMsgSubs.push(sub);
          }
        });
      }
    });

    // Effect to mark messages as read when active contact is viewed
    effect(() => {
      const contactId = this.activeContactId();
      const currentMessages = this.activeMessages();

      if (contactId && currentMessages.length > 0) {
        currentMessages.forEach(msg => {
          if (msg.sender === 'them' && msg.status !== 'read' && msg.key) {
            this.authService.markMessageAsRead(contactId, msg.key);
          }
        });
      }
    });

    effect(() => {
      const handleResize = () => {
        const mobile = window.innerWidth < 768;
        this.isMobile.set(mobile);
        if (!mobile) this.isSidebarOpen.set(true);
      };
      window.addEventListener('resize', handleResize);
      handleResize();
      return () => window.removeEventListener('resize', handleResize);
    });

    // Handle signals with buffering and deduplication
    let pendingSignals: any[] = [];
    this.authService.listenForSignals().subscribe(signal => {
      if (signal) {
        // Ensure we don't process the same signal multiple times
        const signalId = signal.timestamp;
        if (this.processedSignalIds.has(signalId)) return;

        console.log('New signal received from:', signal.fromId);
        if (this.peer()) {
          this.processSignal(signal);
        } else {
          console.log('Peer not ready, buffering signal');
          pendingSignals.push(signal);
        }
      }
    });

    // Watch for peer readiness to process buffered signals
    effect(() => {
      const currentPeer = this.peer();
      if (currentPeer && pendingSignals.length > 0) {
        console.log('Peer ready, processing buffered signals:', pendingSignals.length);
        pendingSignals.forEach(s => this.processSignal(s));
        pendingSignals = [];
      }
    });

    effect(() => {
      const msgs = this.activeMessages();
      const container = this.scrollContainer?.nativeElement;

      // Only scroll if message count increased
      if (msgs.length > this.lastMessageCount) {
        // If it's a new message, check if user is near bottom
        const isNearBottom = container ? (container.scrollHeight - container.scrollTop - container.clientHeight < 100) : true;

        // If it's my message (last one is me), always scroll
        const isMyMessage = msgs.length > 0 && msgs[msgs.length - 1].sender === 'me';

        if (isNearBottom || isMyMessage) {
          this.scrollToBottom();
        }
      }
      this.lastMessageCount = msgs.length;
    });

    // Listen for incoming calls (I am the receiver)
    this.authService.listenForCalls().subscribe(call => {
      if (call && (call.status === 'ringing' || call.status === 'accepted')) {
        const caller = this.contacts().find(c => c.id === call.callerId);
        if (caller && !this.activeCallType()) {
          this.activeContactId.set(caller.id);
          this.activeCallType.set(call.type);
          this.callTimer.set(call.status === 'ringing' ? 'Incoming Call...' : 'Connected');
        }
      } else if (!call && this.activeCallType()) {
        this.activeCallType.set(null);
        this.destroyPeer();
      }
    });
  }

  private processSignal(signal: any) {
    try {
      const currentPeer = this.peer();
      if (currentPeer) {
        console.log('Processing WebRTC signal...');
        currentPeer.signal(JSON.parse(signal.data));
        this.processedSignalIds.add(signal.timestamp);
        this.authService.clearSignal(this.authService.currentUser()?.uid!);
      }
    } catch (e) {
      console.error('Signal processing error', e);
    }
  }

  ngOnDestroy() {
    this.destroyPeer();
    this.globalMsgSubs.forEach(s => s.unsubscribe());
    if (this.statusTimeout) clearTimeout(this.statusTimeout);
  }

  toggleSidebar(state: boolean) { this.isSidebarOpen.set(state); }

  logout() {
    this.authService.logout().subscribe(() => {
      this.router.navigate(['/login']);
    });
  }

  selectContact(id: string) {
    this.activeContactId.set(id);
    if (this.isMobile()) this.isSidebarOpen.set(false);
  }

  // --- Profile Methods ---
  async onProfilePictureSelected(event: any) {
    const file = event.target.files[0];
    if (file) {
      try {
        const url = await this.authService.updateProfilePicture(file);
        this.myProfile.update(p => ({ ...p, avatar: url }));
      } catch (error) {
        console.error('Error uploading profile picture:', error);
        // You could add a toast notification here
      }
    }
  }

  // --- Status Methods ---
  openStatusModal() {
    this.showAddStatusModal.set(true);
  }

  closeStatusModal() {
    this.showAddStatusModal.set(false);
    this.tempStatusImage.set('');
    this.tempStatusText.set('');
  }

  openStatusViewer(status: UserStatus) {
    this.viewingStatus.set(status);
    if (this.statusTimeout) clearTimeout(this.statusTimeout);
    this.statusTimeout = setTimeout(() => {
      this.closeStatusViewer();
    }, 5000);
  }

  closeStatusViewer() {
    this.viewingStatus.set(null);
    if (this.statusTimeout) clearTimeout(this.statusTimeout);
  }

  onStatusImageSelected(event: any) {
    const file = event.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e: any) => {
        this.tempStatusImage.set(e.target.result);
      };
      reader.readAsDataURL(file);
    }
  }

  postStatus() {
    const newStatus: UserStatus = {
      id: Date.now().toString(),
      userName: this.myProfile().name,
      userAvatar: this.myProfile().avatar || 'https://api.dicebear.com/7.x/avataaars/svg?seed=JD',
      image: this.tempStatusImage(),
      text: this.tempStatusText(),
      time: 'Just now',
      isMe: true
    };

    this.statuses.update(s => [newStatus, ...s]);
    this.closeStatusModal();
  }

  // --- Call Methods ---
  async startCall(type: CallType) {
    const contactId = this.activeContactId();
    if (!contactId || !type) return;

    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: type === 'video'
      });

      this.activeCallType.set(type);
      this.secondsElapsed = 0;
      this.callTimer.set('Calling...');

      await this.authService.startCall(contactId, type);
      this.processedSignalIds.clear();
      this.initPeer(contactId, true);

      // Attach local stream to self-preview if video
      if (type === 'video') {
        setTimeout(() => {
          if (this.localVideo) {
            this.localVideo.nativeElement.srcObject = this.localStream!;
          }
        }, 100);
      }

      // Listen for the recipient to accept or hang up
      const sub = this.authService.listenForCalls(contactId).subscribe(call => {
        if (!call) {
          if (this.activeCallType()) this.endCall();
          sub.unsubscribe();
          return;
        }

        if (call.status === 'accepted' && this.callTimer() === 'Calling...') {
          console.log('Call accepted by recipient!');
          this.startTimer();
        }
      });
      this.callSub.set(sub);
    } catch (err) {
      console.error('Failed to get media stream', err);
      alert('Could not access microphone/camera. Please check permissions.');
    }
  }

  async acceptCall() {
    const contactId = this.activeContactId();
    if (!contactId) return;

    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: this.activeCallType() === 'video'
      });

      const currentUser = this.authService.currentUser();
      if (currentUser) {
        await this.authService.updateCallStatus(currentUser.uid, 'accepted');
      }

      this.processedSignalIds.clear();
      this.initPeer(contactId, false);
      this.startTimer();
    } catch (err) {
      console.error('Failed to accept call', err);
      this.endCall();
    }
  }

  private initPeer(remoteId: string, initiator: boolean) {
    const newPeer = new Peer({
      initiator,
      stream: this.localStream,
      trickle: false
    });

    newPeer.on('signal', (data: any) => {
      this.authService.sendSignal(remoteId, data);
    });

    newPeer.on('stream', (stream: MediaStream) => {
      console.log('Received remote stream', stream.getTracks().map(t => t.kind));
      if (this.activeCallType() === 'video' && this.remoteVideo) {
        this.remoteVideo.nativeElement.srcObject = stream;
        this.remoteVideo.nativeElement.play().catch(e => console.error('Video play error:', e));
      } else {
        // Voice mode: Use dynamic Audio object
        const audio = new Audio();
        audio.srcObject = stream;
        audio.play().catch(e => console.error('Audio play error:', e));
      }
    });

    newPeer.on('close', () => this.destroyPeer());
    newPeer.on('error', (err: any) => {
      console.error('Peer error', err);
      this.destroyPeer();
    });

    this.peer.set(newPeer);
  }

  private startTimer() {
    this.secondsElapsed = 0;
    this.clearInterval();
    this.callInterval = setInterval(() => {
      this.secondsElapsed++;
      const mins = Math.floor(this.secondsElapsed / 60);
      const secs = this.secondsElapsed % 60;
      this.callTimer.set(`${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`);
    }, 1000);
  }

  endCall() {
    const contactId = this.activeContactId();
    const currentUser = this.authService.currentUser();

    if (contactId) {
      this.authService.endCallSignaling(contactId);
      this.authService.clearSignal(contactId);
    }
    if (currentUser) {
      this.authService.endCallSignaling(currentUser.uid!);
      this.authService.clearSignal(currentUser.uid!);
    }

    this.activeCallType.set(null);
    this.destroyPeer();
  }

  private destroyPeer() {
    this.clearInterval();
    const sub = this.callSub();
    if (sub) {
      sub.unsubscribe();
      this.callSub.set(null);
    }
    const currentPeer = this.peer();
    if (currentPeer) {
      currentPeer.destroy();
      this.peer.set(null);
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach(track => track.stop());
      this.localStream = undefined;
    }
  }
  private clearInterval() { if (this.callInterval) { clearInterval(this.callInterval); this.callInterval = undefined; } }

  // --- Message Methods ---
  onFileSelected(event: any) {
    const file = event.target.files[0];
    if (!file) return;
    const size = file.size > 1024 * 1024 ? (file.size / (1024 * 1024)).toFixed(1) + ' MB' : (file.size / 1024).toFixed(1) + ' KB';
    const contactId = this.activeContactId();
    const newMessage: Message = {
      id: Date.now(),
      sender: 'me',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: 'sent',
      file: { name: file.name, type: file.type, size: size }
    };
    this.messages.update(prev => ({ ...prev, [contactId]: [...(prev[contactId] || []), newMessage] }));
    event.target.value = '';
  }

  handleEnter(event: Event) {
    event.preventDefault();
    this.handleSendMessage(event);
  }

  addEmoji(emoji: string) {
    this.inputText.set(this.inputText() + emoji);
    this.showEmojiPicker.set(false);
  }

  reactToMessage(msg: Message, emoji: string) {
    if (!msg.key || !this.activeContactId()) return;
    this.authService.reactToMessage(this.activeContactId(), msg.key, emoji);
  }

  handleSendMessage(event: Event) {
    event.preventDefault();
    const text = this.inputText().trim();
    if (!text || !this.activeContactId()) return;

    this.authService.sendMessage(this.activeContactId(), text);
    this.inputText.set('');
  }

  private scrollToBottom() {
    setTimeout(() => { if (this.scrollContainer) this.scrollContainer.nativeElement.scrollTop = this.scrollContainer.nativeElement.scrollHeight; }, 0);
  }
}
