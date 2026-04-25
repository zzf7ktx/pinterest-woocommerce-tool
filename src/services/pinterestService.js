const axios = require('axios');

function createPinterestClient(accessToken) {
  return axios.create({
    baseURL: 'https://api.pinterest.com/v5',
    timeout: 30000,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
  });
}

async function getProfile(accessToken) {
  const client = createPinterestClient(accessToken);
  const response = await client.get('/user_account');
  return response.data;
}

async function listBoards(accessToken) {
  const client = createPinterestClient(accessToken);
  let bookmark;
  const boards = [];

  do {
    const response = await client.get('/boards', {
      params: {
        page_size: 250,
        bookmark,
      },
    });

    boards.push(...(response.data.items || []));
    bookmark = response.data.bookmark;
  } while (bookmark);

  return boards;
}

async function createBoard(accessToken, name) {
  const client = createPinterestClient(accessToken);
  const response = await client.post('/boards', {
    name,
    description: `Auto board for ${name}`,
    privacy: 'PUBLIC',
  });

  return response.data;
}

async function createPin(accessToken, pinPayload) {
  const client = createPinterestClient(accessToken);
  const response = await client.post('/pins', pinPayload);
  return response.data;
}

module.exports = {
  getProfile,
  listBoards,
  createBoard,
  createPin,
};
