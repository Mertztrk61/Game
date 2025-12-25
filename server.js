const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http);
const path = require('path');

app.use(express.static(path.join(__dirname, '.')));

const rooms = {};

io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    socket.on('login', (username) => {
        socket.username = username;
        socket.emit('login_success', { id: socket.id, username: username });
        socket.emit('room_list', getRoomList());
    });

    socket.on('create_room', (roomName) => {
        if (rooms[roomName]) {
            socket.emit('error_msg', 'Room already exists');
            return;
        }
        rooms[roomName] = {
            name: roomName,
            host: socket.id,
            players: [], // { id, username, color, ready }
            status: 'LOBBY' // LOBBY, PLAYING
        };
        joinRoom(socket, roomName);
        io.emit('room_list', getRoomList());
    });

    socket.on('join_room', (roomName) => {
        joinRoom(socket, roomName);
    });

    socket.on('leave_room', () => {
        leaveRoom(socket);
    });

    socket.on('start_game', (settings) => {
        const room = getSocketRoom(socket);
        if (room && room.host === socket.id) {
            room.status = 'PLAYING';
            // Assign colors randomly or sequentially
            const colors = ['green', 'black', 'red', 'blue', 'yellow', 'purple', 'orange', 'cyan'];
            room.players.forEach((p, i) => {
                p.color = colors[i % colors.length];
            });

            io.to(room.name).emit('game_start', {
                players: room.players,
                map: settings.map || 'four_corners',
                seed: Math.random() // Ensure same map/obstacles?
            });
        }
    });

    socket.on('game_command', (cmd) => {
        // cmd: { type: 'MOVE'|'ATTACK', ... }
        const room = getSocketRoom(socket);
        if (room && room.status === 'PLAYING') {
            // Broadcast to everyone ELSE (or all? All is safer for sync)
            cmd.playerId = socket.id;
            io.to(room.name).emit('remote_command', cmd);
        }
    });

    socket.on('disconnect', () => {
        leaveRoom(socket);
        console.log('User disconnected:', socket.id);
    });
});

function joinRoom(socket, roomName) {
    const room = rooms[roomName];
    if (room && room.status === 'LOBBY') {
        if (room.players.length >= 8) {
            socket.emit('error_msg', 'Room full');
            return;
        }
        leaveRoom(socket); // Leave old rooms
        socket.join(roomName);
        room.players.push({ id: socket.id, username: socket.username });
        socket.roomId = roomName;

        io.to(roomName).emit('room_update', room);
    } else {
        socket.emit('error_msg', 'Room not found or in game');
    }
}

function leaveRoom(socket) {
    if (socket.roomId && rooms[socket.roomId]) {
        const room = rooms[socket.roomId];
        room.players = room.players.filter(p => p.id !== socket.id);

        if (room.players.length === 0) {
            delete rooms[socket.roomId];
        } else {
            if (room.host === socket.id) {
                room.host = room.players[0].id; // New host
            }
            io.to(room.name).emit('room_update', room);
        }
        socket.leave(socket.roomId);
        socket.roomId = null;
        io.emit('room_list', getRoomList());
    }
}

function getSocketRoom(socket) {
    return rooms[socket.roomId];
}

function getRoomList() {
    return Object.values(rooms).map(r => ({
        name: r.name,
        playerCount: r.players.length,
        status: r.status
    }));
}

const getLocalIp = () => {
    const { networkInterfaces } = require('os');
    const nets = networkInterfaces();
    for (const name of Object.keys(nets)) {
        for (const net of nets[name]) {
            if (net.family === 'IPv4' && !net.internal) {
                return net.address;
            }
        }
    }
    return 'localhost';
}

const PORT = 3000;
http.listen(PORT, () => {
    console.log(`Server running at http://${getLocalIp()}:${PORT}`);
});
