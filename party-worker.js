// ===== 联机房间引擎（rooms/party-rooms.js 合并，勿手改此段）=====
// 灵狐派对联机房间服务端引擎（单文件、无外部依赖，可直接粘进 Worker）
// 集成方式（由主 Worker 做）：
//   import { PartyRoom, handleRoomRequest } from "./party-rooms.js";  // 或整段粘贴后去掉 export
//   export { PartyRoom };  // Durable Object 类必须从 Worker 入口导出，binding 名 PARTY_ROOM
//   在 fetch 里、/party-api/ 分支内：
//     const roomResp = await handleRoomRequest(request, env, {
//       verifyAdult: async (env, token) => verify(env, token),          // 现有成人 token 校验，返回真值=有效
//       cleanMode: async (env) => (await env.PARTY_KV.get("clean-mode")) === "1",
//     });
//     if (roomResp) return roomResp;
// 成人内容只在运行时从 KV（adult-content / adult-content-en / adult-content-th）读取，源码不含成人条目。
// 隐藏信息（卧底词/牌/骰/雷位/炸弹数/机关牙）只存在 DO 内部 room.g，buildState 白名单下发，
// 私有信息只进 you.secret；pub/log/punish 不含他人隐藏信息。

//__POOLS_START__
const POOLS = {"zh":{"normal":["喝一口","深蹲 10 个，边蹲边大声报数","俯卧撑 8 个，做不了换靠墙俯卧撑 12 个","唱一句大家都熟的歌的副歌，要带感情，跑调也没关系","学一种动物叫 3 声，让大家猜是什么","绕口令三遍：「红凤凰，粉凤凰，红粉凤凰花凤凰」","真心话：说一件你最近的糗事","模仿在场一个人说话 10 秒，让大家猜是谁","给全场每人倒一杯水或饮料，挨个递到手里","单脚站 30 秒，另一只脚不许落地","说出自己的三个小糗事，不许糊弄","用播音腔念一段你手机里最近的通知","原地转 5 圈，再走一条直线给大家看","摆三个搞怪姿势，让大家拍照留念","隔空用屁股写自己的名字，全程要认真","闭上眼睛，摸一样大家递来的东西猜是什么","夸在场每个人一句，每句都不许重复","用偶像剧台词，深情地向一把椅子告白","跳一段 10 秒的自创舞蹈，音乐自己哼","含一口水听大家讲笑话，喷出来就再喝一口","用方言或外语说一句绕口令","做 10 个开合跳，边跳边喊口号","模仿一种职业表演 30 秒，让大家猜","讲一个冷笑话，没人笑就再讲一个","头顶一本书绕场走一圈，不许掉","用非惯用手写自己的名字，给大家看","闭眼原地踏步 30 秒，看看偏出去多远","学猫叫并做招财猫动作 10 秒","给左边的人捶背 30 秒","一口气说出 10 种水果，不许重复不许停","倒着念自己的名字三遍，念错重来","摆出你最丑的表情保持 10 秒，拍照存证","接下来三句话都用唱歌的方式说出来","平板支撑 20 秒，全场一起数秒","模仿天气预报员，播报今晚的天气","无实物表演吃一碗面 30 秒，要有吸溜声","学机器人走路，绕桌子走一圈，动作和声音都要像","倒着说一句话：大家出题，你把整句倒过来念，念错重来","选一个你觉得合适的联系人，发一句「想你了」","用最夸张的语气把这条惩罚大声朗读一遍","和右边的人石头剪刀布，三局两胜，输的人做 5 个深蹲","当新闻主播，播报今晚这局游戏的战况 30 秒","用鼻子哼一首歌，让大家猜歌名，猜不出就再哼一首","向全场说一段正式煽情的致辞，要正式、要煽情","模仿老板训话 30 秒，训的内容就说今晚的游戏表现","用三种不同语气各说一遍「我错了」：撒娇、严肃、委屈","给今晚的赢家端一杯饮料，并鞠躬说「大佬请用」","下一轮你当裁判兼发牌员，负责发牌和判定输赢"],"drink":[{"text":"喝一小口","glasses":[0.18]},{"text":"喝两小口","glasses":[0.32]},{"text":"喝小半杯","glasses":[0.35]},{"text":"喝半杯","glasses":[0.5]},{"text":"喝半杯，喝完亮杯底","glasses":[0.5]},{"text":"喝大半杯","glasses":[0.75]},{"text":"喝一整杯","glasses":[1]},{"text":"喝一整杯，分两口喝完","glasses":[1]},{"text":"分两次小口喝完两杯，可用饮料","glasses":[1,1]},{"text":"分三次小口喝完，可用饮料","glasses":[1,1,1]},{"text":"你喝一杯，再邀请一位自愿陪喝","glasses":[1,1],"sub":"你喝一杯，愿意陪喝的人也喝一杯，不勉强"},{"text":"你喝半杯，再邀请一位自愿陪喝","glasses":[0.5,0.5],"sub":"你喝半杯，愿意陪喝的人也喝半杯，不勉强"},{"text":"你喝半杯，邀请左边自愿碰杯","glasses":[0.5,0.5],"sub":"对方愿意就各喝半杯，不愿意只你喝"},{"text":"你喝半杯，邀请右边自愿碰杯","glasses":[0.5,0.5],"sub":"对方愿意就各喝半杯，不愿意只你喝"},{"text":"你喝一杯，邀请左边自愿碰杯","glasses":[1,1],"sub":"对方愿意就各喝一杯，不愿意只你喝"},{"text":"你喝一杯，邀请右边自愿碰杯","glasses":[1,1],"sub":"对方愿意就各喝一杯，不愿意只你喝"},{"text":"你喝一杯，再邀请一位自愿者喝半杯","glasses":[1,0.5],"sub":"没人愿意就只你喝"},{"text":"你喝一小口，全场自愿举杯","glasses":[0.18],"sub":"其他人自愿举杯、量自选，不勉强"},{"text":"你喝小半杯，再邀请一位自愿者喝小半杯","glasses":[0.35,0.35],"sub":"没人愿意就只你喝"},{"text":"分两次小口喝完两杯，中间歇一口气，可用饮料","glasses":[1,1]}],"wd":[["豆浆","牛奶"],["饺子","包子"],["口红","唇膏"],["钢琴","电子琴"],["婚纱","礼服"],["眉毛","胡须"],["辣椒","芥末"],["金鱼","鲤鱼"],["牛奶","酸奶"],["面包","蛋糕"],["咖啡","奶茶"],["火锅","麻辣烫"],["啤酒","白酒"],["西瓜","哈密瓜"],["葡萄","提子"],["草莓","樱桃"],["香蕉","芭蕉"],["橙子","橘子"],["柠檬","柚子"],["土豆","红薯"],["黄瓜","丝瓜"],["白菜","生菜"],["猪肉","牛肉"],["鸡蛋","鸭蛋"],["米饭","面条"],["馒头","花卷"],["汤圆","元宵"],["冰淇淋","雪糕"],["巧克力","糖果"],["饼干","薯片"],["花生","瓜子"],["核桃","杏仁"],["狮子","老虎"],["熊猫","考拉"],["兔子","仓鼠"],["乌龟","螃蟹"],["蝴蝶","蜜蜂"],["蚊子","苍蝇"],["鲨鱼","鲸鱼"],["企鹅","海豹"],["手机","平板电脑"],["电脑","电视"],["相机","摄像机"],["耳机","音箱"],["手表","闹钟"],["眼镜","墨镜"],["雨伞","雨衣"],["帽子","围巾"],["袜子","手套"],["皮鞋","运动鞋"],["背包","手提包"],["钥匙","门卡"],["牙刷","牙膏"],["毛巾","浴巾"],["枕头","被子"],["沙发","椅子"],["冰箱","空调"],["洗衣机","烘干机"],["电梯","扶梯"],["自行车","电动车"],["汽车","摩托车"],["火车","高铁"],["飞机","直升机"],["轮船","游艇"],["老师","校长"],["医生","护士"],["警察","保安"],["厨师","服务员"],["歌手","演员"],["画家","摄影师"],["游泳","潜水"],["跑步","竞走"],["篮球","足球"],["乒乓球","羽毛球"],["滑雪","滑冰"],["瑜伽","太极"],["春节","元宵节"],["中秋节","端午节"],["生日","纪念日"],["婚礼","订婚宴"],["考试","面试"],["旅行","出差"],["大海","湖泊"],["高山","丘陵"],["沙漠","草原"],["森林","竹林"],["太阳","月亮"],["星星","流星"],["下雨","下雪"],["台风","暴雨"],["小说","漫画"],["电影","电视剧"],["音乐","舞蹈"],["书法","绘画"],["筷子","勺子"],["碗","盘子"],["床","沙发床"],["风扇","空调扇"]],"truth":["你最近一次哭是因为什么？","你手机里最舍不得删的一张照片是什么？","你做过最丢脸的一件事是什么？","你暗恋过在场的谁吗？不用说名字，说有没有就行","你最后悔的一次冲动消费是什么？","你小时候最怕什么？现在还怕吗？","你撒过最大的一个谎是什么？","如果明天不用上班，你最想干什么？","你觉得自己最大的缺点是什么？","你最近一次失眠在想什么？","你偷偷羡慕过谁？羡慕他什么？","你最想改掉的一个习惯是什么？","你人生中做过最勇敢的一件事是什么？","你最想对过去的自己说一句话是什么？","你的初恋是什么时候的事？现在还有联系吗？","你收到过最奇怪的一份礼物是什么？","你最讨厌别人对你做什么？","你私底下有个什么不为人知的小爱好？","你最近一次心动是因为什么？","如果可以交换人生一天，你想和谁换？","你最怕被别人发现的一件事是什么？","你钱包里现在有多少钱？大概说个数","你最想去但一直没去成的地方是哪里？","你对在场谁的第一印象最离谱？说说当时怎么想的","你做过最幼稚的一件事是什么？","你最近一次说「没事」其实有事，是什么时候？","你的梦想是什么？小时候的和现在的各说一个","你最受不了自己身上的哪一点？","你有没有偷偷查过谁的朋友圈或动态？","你觉得爱情里最重要的是什么？","你最想感谢但一直没说出口的人是谁？","你上一次大笑到停不下来是因为什么？","你有什么一直瞒着父母的事？挑一件能说的","如果中了五百万，你第一件事做什么？","你最害怕失去什么？","你觉得在场谁最靠谱？为什么？","你最近一次生气是因为什么？","你有什么怪癖是别人受不了的？","你谈过几次恋爱？最长的一次多久？","你最想学会的一项技能是什么？","你有没有在背后吐槽过在场的人？吐槽了什么？","你人生中最幸运的一次是什么？","你现在最想见的人是谁？","你觉得自己几年后会是什么样？"],"dare":["学一种动物叫 3 声，让大家猜","用播音腔念一段你手机里最近的通知","模仿在场一个人说话 10 秒，让大家猜是谁","跳一段 10 秒自创舞蹈，音乐自己哼","绕口令三遍：「红凤凰，粉凤凰，红粉凤凰花凤凰」","摆三个搞怪姿势让大家拍照","隔空用屁股写自己的名字","单脚站 30 秒","原地转 5 圈再走一条直线","用方言或外语说一句绕口令","含一口水听大家讲笑话，喷出来重来","闭眼摸一样大家递来的东西猜是什么","给全场每人倒一杯水或饮料递到手里","夸在场每个人一句，不许重复","用偶像剧台词向一把椅子深情告白","学机器人走路绕桌子一圈，动作声音都要像","模仿天气预报员播报今晚天气","无实物表演吃一碗面 30 秒，要有吸溜声","用鼻子哼一首歌让大家猜歌名","当新闻主播播报今晚这局游戏的战况 30 秒","用三种语气各说一遍「我错了」：撒娇、严肃、委屈","向全场说一段正式煽情的致辞","模仿老板训话 30 秒，训今晚的游戏表现","倒着念自己的名字三遍，念错重来","头顶一本书绕场走一圈，不许掉","闭眼原地踏步 30 秒，看看偏出去多远","学猫叫并做招财猫动作 10 秒","一口气说出 10 种水果，不许重复不许停","摆出你最丑的表情保持 10 秒拍照存证","接下来三句话都用唱歌的方式说","平板支撑 20 秒，全场一起数秒","深蹲 10 个边蹲边大声报数","俯卧撑 8 个，做不了换靠墙俯卧撑 12 个","唱一句大家都熟的歌的副歌，要带感情","给左边的人捶背 30 秒","用非惯用手写自己的名字给大家看","倒着说一句话：大家出题，你把整句倒过来念","选一个合适的联系人发一句「想你了」","用最夸张的语气把这条大冒险大声朗读一遍","和右边的人石头剪刀布三局两胜，输的人做 5 个深蹲","给今晚的赢家端一杯饮料并鞠躬说「大佬请用」","模仿一种职业表演 30 秒让大家猜","讲一个冷笑话，没人笑就再讲一个","学企鹅走路绕场一圈"],"xj":[["A","指定牌：抽到的人指定任意一人受罚。"],["2","小姐牌：抽到的人成为「小姐」。之后谁受罚，小姐都要陪同一起做，直到下一张 2 出现交接。"],["3","逛三园：抽到的人起头「动物园里有什么」，轮流接词，接不上或重复的人受罚。"],["4","摸鼻子：抽到的人悄悄摸鼻子，其他人跟着摸，最后一个摸到的人受罚。"],["5","照相机：抽到的人喊「照相机」，全场定格 3 秒，先动的人受罚。"],["6","柳树扭：抽到的人说「X 棵柳树扭 X 扭」并扭 X 下，下一位 X+1，接错或扭错受罚。"],["7","逢 7 过：从抽到的人开始报数，遇到 7 和 7 的倍数要喊「过」，喊错受罚。"],["8","厕所牌：留着自己用，之后轮到自己受罚时可免罚一次。"],["9","自罚：抽到的人自己受罚。"],["10","神经病：抽到的人成为「神经病」，谁跟他说话谁受罚，直到下一张 10 交接。"],["J","左边受罚：抽到者左手边的人受罚。"],["Q","右边受罚：抽到者右手边的人受罚。"],["K","国王牌：第一张 K 由抽到者定一条全场规则；之后再抽到 K，抽到者按规则执行并受罚加倍。"]]},"en":{"normal":["Take a sip","Do 10 squats, counting out loud as you squat","8 push-ups; if you can't, switch to 12 wall push-ups","Sing a line from the chorus of a song everyone knows, with feeling — off-key is fine","Imitate an animal's call 3 times and have everyone guess what it is","Tongue twister three times: 「Red phoenix, pink phoenix, red-pink phoenix, flowered phoenix」","Truth: Tell a recent embarrassing story of yours","Imitate someone here talking for 10 seconds and let everyone guess who it is","Pour a glass of water or a drink for everyone, handing each one to them in turn","Stand on one foot for 30 seconds; the other foot must not touch the ground","Tell three embarrassing things about yourself, no bluffing.","Read a recent notification on your phone in a news-anchor voice","Spin 5 times in place, then walk a straight line for everyone to see","Strike three silly poses and let everyone take photos as keepsakes","Write your own name in the air with your butt，and stay serious the whole time","Close your eyes, touch something the others hand you and guess what it is","Compliment each person present with one sentence; no sentence may be repeated","Using lines from an idol drama, confess your love deeply to a chair","Do a 10-second improvised dance while humming the music yourself.","Hold a mouthful of water while everyone tells jokes; if you spit it out, take another mouthful","Say a tongue twister in a dialect or foreign language","Do 10 jumping jacks while chanting a slogan","Act out a profession for 30 seconds and let everyone guess","Tell a cold joke; if no one laughs, tell another one.","Walk one lap around the room with a book on your head; it must not fall","Write your name with your non-dominant hand and show everyone","March in place with your eyes closed for 30 seconds and see how far you've drifted","Meow like a cat and do beckoning-cat gestures for 10 seconds","Give the person on your left a back-thumping massage for 30 seconds","Name 10 fruits in one breath — no repeats, no pausing","Say your own name backwards three times; if you get it wrong, start over","Make your ugliest face and hold it for 10 seconds, with a photo taken as evidence","Sing your next three sentences out loud","Plank for 20 seconds, count seconds together","Imitate a weather forecaster and report tonight's weather","Mime eating a bowl of noodles for 30 seconds, with slurping sounds","Walk like a robot, one lap around the table; both movements and sounds must match","Say a sentence backwards: the group gives you a line, and you read the whole thing backwards; if you get it wrong, start over","Choose a contact you think is appropriate and send them「I miss you」","Read this forfeit aloud in the most exaggerated tone","Play rock-paper-scissors with the person on your right, best of three, the loser does 5 squats","As a news anchor, report tonight's game results for 30 seconds","Hum a song with your nose and have everyone guess the title; if they can't guess it, hum another song","Give a formal, emotional speech to everyone — it must be formal and it must be emotional","Imitate a boss lecturing for 30 seconds, and make the lecture about tonight's game performance","Say \"I was wrong\" once in each of three different tones: playful, serious, and aggrieved","Bring tonight's winner a drink, and bow, saying 「Please enjoy, boss」","Next round, you are the referee and dealer, responsible for dealing cards and deciding the winner."],"drink":[{"text":"Take a small sip","glasses":[0.18]},{"text":"Take two small sips","glasses":[0.32]},{"text":"Drink less than half a glass","glasses":[0.35]},{"text":"Drink half a glass","glasses":[0.5]},{"text":"Drink half a glass, then show the bottom of the glass","glasses":[0.5]},{"text":"Drink most of a glass","glasses":[0.75]},{"text":"Drink a whole glass","glasses":[1]},{"text":"Drink a whole glass, finished in two gulps","glasses":[1]},{"text":"Drink two cups in two small sips; a beverage may be used.","glasses":[1,1]},{"text":"Drink it in three small sips; a beverage may be used.","glasses":[1,1,1]},{"text":"You drink one glass, then invite one person who is willing to drink with you.","glasses":[1,1],"sub":"You drink one glass; anyone willing to drink with you also drinks one glass, no pressure."},{"text":"You drink half a glass, then invite one person who is willing to drink with you.","glasses":[0.5,0.5],"sub":"You drink half a glass; anyone willing to drink with you also drinks half a glass, no pressure."},{"text":"You drink half a glass, and invite the person on your left to clink glasses voluntarily.","glasses":[0.5,0.5],"sub":"If the other person is willing, each drinks half a cup; if not, only you drink"},{"text":"You drink half a glass, and invite the person on your right to clink glasses voluntarily.","glasses":[0.5,0.5],"sub":"If the other person is willing, each drinks half a cup; if not, only you drink"},{"text":"You drink one glass, and invite the person on your left to clink glasses voluntarily.","glasses":[1,1],"sub":"If the other person is willing, each drinks one cup; if not, only you drink"},{"text":"You drink one glass, and invite the person on your right to clink glasses voluntarily.","glasses":[1,1],"sub":"If the other person is willing, each drinks one cup; if not, only you drink"},{"text":"You drink one glass, then invite one volunteer to drink half a glass.","glasses":[1,0.5],"sub":"If no one's willing, only you drink"},{"text":"You take a small sip; everyone is welcome to raise their glass voluntarily.","glasses":[0.18],"sub":"Everyone else raises a glass voluntarily, amount of their own choosing, no pressure"},{"text":"You drink a little less than half a glass, then invite one volunteer to drink a little less than half a glass.","glasses":[0.35,0.35],"sub":"If no one's willing, only you drink"},{"text":"Drink two cups in two small sips, with a breather in between; a beverage may be used.","glasses":[1,1]}],"wd":[["Soy milk","Milk"],["dumpling","Bun"],["Lipstick","Lip balm"],["Piano","Electronic keyboard"],["Wedding dress","Formal dress"],["Eyebrows","Beard"],["Chili pepper","Wasabi"],["Goldfish","carp"],["Milk","Yogurt"],["bread","Cake"],["Coffee","Milk tea"],["Hot pot","Malatang"],["Beer","Chinese liquor"],["Watermelon","Hami melon"],["Grape","Grapes"],["Strawberry","Cherry"],["banana","Plantain"],["Orange","Tangerine"],["Lemon","Pomelo"],["Potato","Sweet potato"],["Cucumber","Luffa"],["Cabbage","Lettuce"],["Pork","Beef"],["Egg","Duck egg"],["Rice","noodles"],["steamed bun","Steamed roll"],["Tangyuan","Sweet rice balls"],["Ice cream","ice cream bar"],["Chocolate","Candy"],["cookie","Potato chips"],["Peanut","Sunflower Seeds"],["Walnut","Almond"],["Lion","Tiger"],["Panda","Koala"],["Rabbit","Hamster"],["Turtle","Crab"],["Butterfly","Bee"],["Mosquito","Fly"],["Shark","Whale"],["Penguin","Seal"],["Phone","Tablet"],["Computer","TV"],["Camera","Camcorder"],["Headphones","speaker"],["Watch","Alarm clock"],["Glasses","Sunglasses"],["umbrella","raincoat"],["Hat","Scarf"],["Socks","Glove"],["Leather shoes","Sneakers"],["Backpack","Handbag"],["Key","Keycard"],["Toothbrush","Toothpaste"],["Towel","Bath towel"],["Pillow","Quilt"],["Sofa","Chair"],["Fridge","Air conditioner"],["Washing machine","Dryer"],["Elevator","Escalator"],["Bicycle","Electric scooter"],["Car","Motorcycle"],["Train","high-speed rail"],["airplane","Helicopter"],["Ship","Yacht"],["Teacher","Principal"],["Doctor","Nurse"],["Police officer","Security guard"],["Chef","Waiter"],["Singer","Actor"],["Painter","Photographer"],["Swimming","Diving"],["Running","Race walking"],["Basketball","Soccer"],["Table tennis","Badminton"],["Skiing","Ice skating"],["Yoga","Tai Chi"],["Spring Festival","Lantern Festival"],["Mid-Autumn Festival","Dragon Boat Festival"],["Birthday","Anniversary"],["Wedding","Engagement banquet"],["Exam","interview"],["Travel","Business trip"],["The sea","Lake"],["high mountain","Hills"],["Desert","Grassland"],["Forest","Bamboo forest"],["Sun","Moon"],["Star","Shooting star"],["Rain","Snow"],["Typhoon","Rainstorm"],["Novel","Comics"],["Movie","TV series"],["music","Dancing"],["Calligraphy","Drawing"],["Chopsticks","Spoon"],["Bowl","Plate"],["Bed","Sofa bed"],["fan","Air cooler"]],"truth":["What made you cry most recently?","What is the one photo on your phone that you are most reluctant to delete?","What is the most embarrassing thing you've ever done?","Have you ever had a crush on anyone here? No need to say who, just say yes or no.","What is the impulse purchase you regret most?","What were you most afraid of as a child? Are you still afraid of it now?","What is the biggest lie you've ever told?","If you didn't have to go to work tomorrow, what would you most want to do?","What do you think your biggest flaw is?","What were you thinking about the last time you couldn't sleep?","Who have you secretly envied? What did you envy about them?","What is one habit you most want to break?","What is the bravest thing you've ever done in your life?","What is one sentence you most want to say to your past self?","When was your first love? Are you still in contact now?","What is the strangest gift you've ever received?","What do you most hate other people doing to you?","What's a little hobby you have that nobody knows about?","What made your heart flutter most recently?","If you could swap lives with someone for one day, who would you swap with?","What is one thing you are most afraid of others finding out?","How much money is in your wallet right now? Give a rough number","What place do you most want to go to but have never managed to visit?","Who among those present gave you the most outrageous first impression? Tell us what you thought at the time.","What is the most childish thing you've ever done?","When was the last time you said \"It's fine\" when something was actually wrong?","What is your dream? Give one from childhood and one from now.","What is the one thing about yourself that you can least stand?","Have you ever secretly checked someone's Moments or updates?","What do you think matters most in love?","Who is the person you most want to thank but have never been able to tell?","What was the last thing that made you laugh so hard you couldn't stop?","What is something you've been hiding from your parents? Pick one you can talk about.","If you won five million, what is the first thing you would do?","What are you most afraid of losing?","Who here do you think is the most reliable? Why?","What made you angry most recently?","What quirky habit do you have that others can't stand?","How many relationships have you had? How long was the longest one?","What is one skill you most want to learn?","Have you ever complained about anyone here behind their back? What did you say?","What was the luckiest moment of your life?","Who do you most want to see right now?","What do you think you'll be like a few years from now?"],"dare":["Imitate an animal's call 3 times and have everyone guess","Read a recent notification on your phone in a news-anchor voice","Imitate someone here talking for 10 seconds and let everyone guess who it is","Do a 10-second improvised dance, humming the music yourself.","Tongue twister three times: 「Red phoenix, pink phoenix, red-pink phoenix, flowered phoenix」","Strike three silly poses and let everyone take photos","Write your name in the air with your butt","Stand on one foot for 30 seconds","Spin 5 times in place, then walk a straight line","Say a tongue twister in a dialect or foreign language","Hold a mouthful of water while everyone tells jokes; if you spit it out, start over","With your eyes closed, touch something the others hand you and guess what it is","Pour a glass of water or a drink for everyone and hand it to them","Compliment each person present with one sentence; no repeats","Confess your love deeply to a chair using lines from an idol drama","Walk like a robot one lap around the table; both movements and sounds must match","Imitate a weather forecaster reporting tonight's weather","Mime eating a bowl of noodles for 30 seconds, with slurping sounds","Hum a song with your nose and have everyone guess the title","As a news anchor, report tonight's game results for 30 seconds","Say \"I was wrong\" once in each of three tones: playful, serious, and aggrieved","Give a formal, emotional speech to everyone","Imitate a boss lecturing for 30 seconds about tonight's game performance","Say your own name backwards three times; if you get it wrong, start over","Walk one lap around the room with a book on your head; it must not fall","March in place with your eyes closed for 30 seconds and see how far you've drifted","Meow like a cat and do beckoning-cat gestures for 10 seconds","Name 10 fruits in one breath — no repeats, no pausing","Make your ugliest face and hold it for 10 seconds while a photo is taken as evidence","Say your next three sentences by singing them","Plank for 20 seconds, count seconds together","Do 10 squats, counting out loud as you squat","8 push-ups; if you can't, switch to 12 wall push-ups","Sing a line from the chorus of a song everyone knows, with feeling","Give the person on your left a back-thumping massage for 30 seconds","Write your name with your non-dominant hand and show everyone","Say a sentence backwards: the group gives you a line, and you read the whole thing backwards","Choose an appropriate contact and send them「I miss you」","Read this Dare aloud in the most exaggerated tone","Play rock-paper-scissors with the person on your right, best of three; the loser does 5 squats","Bring tonight's winner a drink and bow, saying 「Please enjoy, boss」","Act out a profession for 30 seconds and let everyone guess","Tell a cold joke; if no one laughs, tell another one.","Walk like a penguin one lap around the room"],"xj":[["A","Designate Card: whoever draws it picks anyone to take the forfeit."],["2","Miss Card: whoever draws it becomes the “Miss.” After that, whenever anyone gets a forfeit, the Miss must do it along with them until the next 2 appears to take over."],["3","Three Gardens: whoever draws it starts with \"What's in the zoo?\", then take turns naming things; anyone who can't come up with one or repeats a word takes a forfeit."],["4","Touch Your Nose: the person who draws this quietly touches their nose, everyone else follows, and the last one to touch their nose does a forfeit."],["5","Camera: whoever draws it shouts 「Camera」, everyone freezes for 3 seconds, and the first person to move gets a forfeit."],["6","Willow Twist: The person who draws it says 「X willow trees twist X times」 and twists X times, the next person goes X+1. Get the line or the twists wrong and you take a forfeit."],["7","Pass on 7: counting starts with whoever draws it; on 7 and multiples of 7 you must say \"Pass\" — say it wrong and you take a forfeit."],["8","Toilet Card: Keep it for yourself; the next time it is your turn to receive a forfeit, you may waive it once."],["9","Self-forfeit: whoever draws it takes the forfeit themselves."],["10","Psycho: The person who draws it becomes the 'Psycho'; anyone who talks to them gets a forfeit, until the next 10 is handed over."],["J","Left-side forfeit: the person to the drawer's left gets the forfeit."],["Q","Right side takes the forfeit: the person to the right of whoever draws it takes the forfeit."],["K","King Card: whoever draws the first K sets one rule for everyone; for each K drawn after that, the drawer follows the rule and takes double the forfeit."]]},"th":{"normal":["ดื่มหนึ่งอึก","สควอต 10 ครั้ง ตอนสควอตให้ตะโกนนับเสียงดัง","วิดพื้น 8 ที ถ้าไม่ไหวเปลี่ยนเป็นวิดพื้นกับกำแพง 12 ที","ร้องท่อนฮุกของเพลงที่ทุกคนรู้จักสักหนึ่งท่อน ใส่อารมณ์ด้วย ร้องเพี้ยนก็ไม่เป็นไร","เลียนเสียงสัตว์หนึ่งชนิด 3 ครั้ง ให้ทุกคนทายว่าเป็นตัวอะไร","พูดประโยคลิ้นพันกันสามรอบ：「หงเฟิ่งหวง เฟิ่นเฟิ่งหวง หงเฟิ่นเฟิ่งหวง ฮวาเฟิ่งหวง」","ความจริง: เล่าเรื่องน่าอายล่าสุดของคุณมาหนึ่งเรื่อง","เลียนแบบวิธีพูดของคนหนึ่งในวง 10 วินาที ให้ทุกคนทายว่าเป็นใคร","รินน้ำหรือเครื่องดื่มให้ทุกคนในวงคนละแก้ว แล้วเดินยื่นให้ถึงมือทีละคน","ยืนขาเดียว 30 วินาที，ห้ามให้อีกขาแตะพื้น","เล่าเรื่องน่าอายเล็กๆ ของตัวเองมาสามเรื่อง，ห้ามมั่ว","อ่านข้อความแจ้งเตือนล่าสุดในมือถือของคุณด้วยน้ำเสียงผู้ประกาศข่าว","หมุนตัวอยู่กับที่ 5 รอบ，แล้วเดินเป็นเส้นตรงให้ทุกคนดู","ทำท่าตลกสามท่า ให้ทุกคนถ่ายรูปเป็นที่ระลึก","ใช้ก้นเขียนชื่อตัวเองกลางอากาศ ทำให้ตั้งใจตลอดเลยนะ","หลับตา แล้วคลำของหนึ่งที่ทุกคนยื่นให้ ทายว่าเป็นอะไร","ชมทุกคนที่อยู่ในวงคนละหนึ่งประโยค และทุกประโยคห้ามซ้ำกัน","ใช้บทพูดจากละครรักน้ำเน่า，สารภาพรักกับเก้าอี้ตัวหนึ่งอย่างลึกซึ้ง","เต้นท่าที่คิดเอง 10 วินาที ฮัมเพลงเองไปด้วย","อมน้ำไว้หนึ่ง ngụm แล้วฟังทุกคนเล่าเรื่องตลก ถ้าพ่นออกมาก็ต้องดื่มอีก ngụm","พูดลิ้นพันกันหนึ่งประโยคด้วยภาษาถิ่นหรือภาษาต่างประเทศ","กระโดดตบ 10 ครั้ง ตะโกนสโลแกนไปด้วยตอนกระโดด","เลียนแบบอาชีพหนึ่งอาชีพ แสดง 30 วินาที ให้ทุกคนทาย","เล่ามุกแป้กหนึ่งเรื่อง，ถ้าไม่มีใครขำก็เล่าอีกเรื่อง","วางหนังสือบนหัวแล้วเดินวนรอบสนามหนึ่งรอบ ห้ามหล่น","เขียนชื่อตัวเองด้วยมือข้างที่ไม่ถนัด，ให้ทุกคนดู","หลับตาย่ำเท้าอยู่กับที่ 30 วินาที ดูว่าจะเบนออกไปไกลแค่ไหน","เลียนเสียงแมวและทำท่าแมวนำโชค 10 วินาที","ทุบนวดหลังให้คนทางซ้าย 30 วินาที","บอกชื่อผลไม้ 10 ชนิดในลมหายใจเดียว ห้ามซ้ำ ห้ามหยุด","อ่านชื่อตัวเองย้อนหลัง 3 รอบ อ่านผิดเริ่มใหม่","ทำหน้าตาน่าเกลียดที่สุดของคุณ ค้างไว้ 10 วินาที แล้วถ่ายรูปเก็บไว้เป็นหลักฐาน","สามประโยคต่อไปนี้ให้พูดออกมาเป็นเพลงทั้งหมด","แพล้งค์ 20 วินาที ทุกคนนับวินาทีพร้อมกัน","เลียนแบบนักพยากรณ์อากาศ รายงานสภาพอากาศของคืนนี้","แสดงท่ากินบะหมี่หนึ่งชามแบบไม่มีของจริง 30 วินาที ต้องมีเสียงซู้ดด้วย","ทำท่าเดินเหมือนหุ่นยนต์ แล้วเดินวนรอบโต๊ะหนึ่งรอบ ทั้งท่าทางและเสียงต้องเหมือน","พูดประโยคย้อนหลัง: ทุกคนตั้งโจทย์ แล้วคุณอ่านทั้งประโยคย้อนกลับ อ่านผิดเริ่มใหม่","เลือกคนในรายชื่อที่คุณคิดว่าเหมาะสม แล้วส่งข้อความว่า 「คิดถึงนะ」","อ่านบทลงโทษนี้ด้วยน้ำเสียงเว่อร์ที่สุดออกเสียงดังๆ หนึ่งรอบ","เป่ายิ้งฉุบกับคนทางขวา สามเกมชนะสองเกม คนแพ้ทำสควอท 5 ครั้ง","สวมบทผู้ประกาศข่าว，รายงานสถานการณ์เกมตานี้ของคืนนี้ 30 วินาที","ฮัมเพลงหนึ่งเพลงด้วยจมูก，ให้ทุกคนทายชื่อเพลง，ถ้าทายไม่ออกก็ฮัมอีกเพลง","พูดสุนทรพจน์ให้ทั้งวงฟัง ต้องเป็นทางการ ต้องซึ้งกินใจ","เลียนแบบเจ้านายดุพนักงาน 30 วินาที เนื้อหาที่ดุก็เอาการเล่นเกมคืนนี้มาพูด","พูดว่า「ฉันผิดไปแล้ว」ด้วยน้ำเสียงต่างกันสามแบบ แบบละครั้ง：อ้อน、จริงจัง、น้อยใจ","ยกเครื่องดื่มหนึ่งแก้วไปให้ผู้ชนะของคืนนี้ แล้วโค้งคำนับพูดว่า「เชิญครับลูกพี่」","รอบหน้าคุณเป็นทั้งกรรมการและคนแจกไพ่ มีหน้าที่แจกไพ่และตัดสินแพ้ชนะ"],"drink":[{"text":"ดื่มหนึ่งอึกเล็ก","glasses":[0.18]},{"text":"ดื่มสองอึกเล็ก","glasses":[0.32]},{"text":"ดื่มน้อยกว่าครึ่งแก้ว","glasses":[0.35]},{"text":"ดื่มครึ่งแก้ว","glasses":[0.5]},{"text":"ดื่มครึ่งแก้ว ดื่มหมดแล้วหงายก้นแก้วให้ดู","glasses":[0.5]},{"text":"ดื่มเกินครึ่งแก้ว","glasses":[0.75]},{"text":"ดื่มหมดแก้ว","glasses":[1]},{"text":"ดื่มหมดแก้ว แบ่งดื่มสองอึกให้หมด","glasses":[1]},{"text":"จิบทีละนิดให้หมดสองแก้วในสองครั้ง，ใช้เครื่องดื่มได้","glasses":[1,1]},{"text":"จิบทีละนิดให้หมดในสามครั้ง，ใช้เครื่องดื่มได้","glasses":[1,1,1]},{"text":"คุณดื่มหนึ่งแก้ว แล้วชวนหนึ่งคนที่สมัครใจดื่มเป็นเพื่อน","glasses":[1,1],"sub":"คุณดื่มหนึ่งแก้ว ใครยินดีดื่มเป็นเพื่อนก็ดื่มหนึ่งแก้ว ไม่บังคับ"},{"text":"คุณดื่มครึ่งแก้ว แล้วชวนหนึ่งคนที่สมัครใจดื่มเป็นเพื่อน","glasses":[0.5,0.5],"sub":"คุณดื่มครึ่งแก้ว ใครยินดีดื่มเป็นเพื่อนก็ดื่มครึ่งแก้ว ไม่บังคับ"},{"text":"คุณดื่มครึ่งแก้ว ชวนคนทางซ้ายชนแก้วตามความสมัครใจ","glasses":[0.5,0.5],"sub":"ถ้าอีกฝ่ายยินยอม ก็ดื่มกันคนละครึ่งแก้ว ถ้าไม่ยินยอม ให้คุณดื่มคนเดียว"},{"text":"คุณดื่มครึ่งแก้ว ชวนคนทางขวาชนแก้วตามความสมัครใจ","glasses":[0.5,0.5],"sub":"ถ้าอีกฝ่ายยินยอม ก็ดื่มกันคนละครึ่งแก้ว ถ้าไม่ยินยอม ให้คุณดื่มคนเดียว"},{"text":"คุณดื่มหนึ่งแก้ว ชวนคนทางซ้ายชนแก้วตามความสมัครใจ","glasses":[1,1],"sub":"ถ้าอีกฝ่ายยินยอม ก็ดื่มกันคนละหนึ่งแก้ว ถ้าไม่ยินยอม ให้คุณดื่มคนเดียว"},{"text":"คุณดื่มหนึ่งแก้ว ชวนคนทางขวาชนแก้วตามความสมัครใจ","glasses":[1,1],"sub":"ถ้าอีกฝ่ายยินยอม ก็ดื่มกันคนละหนึ่งแก้ว ถ้าไม่ยินยอม ให้คุณดื่มคนเดียว"},{"text":"คุณดื่มหนึ่งแก้ว แล้วชวนคนที่สมัครใจหนึ่งคนดื่มครึ่งแก้ว","glasses":[1,0.5],"sub":"ถ้าไม่มีใครยอมก็ให้คุณดื่มคนเดียว"},{"text":"คุณจิบเล็กน้อย ทั้งวงยกแก้วตามความสมัครใจ","glasses":[0.18],"sub":"คนอื่นๆ ยกแก้วตามสมัครใจ ปริมาณเลือกเอง ไม่บังคับ"},{"text":"คุณดื่มไม่ถึงครึ่งแก้ว แล้วชวนคนที่สมัครใจหนึ่งคนดื่มไม่ถึงครึ่งแก้ว","glasses":[0.35,0.35],"sub":"ถ้าไม่มีใครยอมก็ให้คุณดื่มคนเดียว"},{"text":"จิบทีละนิดให้หมดสองแก้วในสองครั้ง，เว้นพักหายใจกลางทาง，ใช้เครื่องดื่มได้","glasses":[1,1]}],"wd":[["นมถั่วเหลือง","นม"],["เกี๊ยว","ซาลาเปา"],["ลิปสติก","ลิปสติก"],["เปียโน","คีย์บอร์ดไฟฟ้า"],["ชุดแต่งงาน","ชุดราตรี"],["คิ้ว","หนวดเครา"],["พริก","วาซาบิ"],["ปลาทอง","ปลาคาร์ป"],["นม","โยเกิร์ต"],["ขนมปัง","เค้ก"],["กาแฟ","ชานม"],["หม้อไฟ","สุกี้หม่าล่า"],["เบียร์","เหล้าขาว"],["แตงโม","แคนตาลูป"],["องุ่น","องุ่น"],["สตรอว์เบอร์รี","เชอร์รี่"],["กล้วย","กล้วย"],["ส้ม","ส้มจีน"],["มะนาว","ส้มโอ"],["มันฝรั่ง","มันเทศ"],["แตงกวา","บวบ"],["ผักกาดขาว","ผักกาดหอม"],["หมู","เนื้อวัว"],["ไข่ไก่","ไข่เป็ด"],["ข้าวสวย","เส้นบะหมี่"],["หมั่นโถว","หมั่นโถวเกลียว"],["บัวลอย","หยวนเซียว"],["ไอศกรีม","ไอติม"],["ช็อกโกแลต","ลูกอม"],["คุกกี้","มันฝรั่งทอด"],["ถั่วลิสง","เมล็ดทานตะวัน"],["วอลนัท","อัลมอนด์"],["สิงโต","เสือ"],["แพนด้า","โคอาลา"],["กระต่าย","แฮมสเตอร์"],["เต่า","ปู"],["ผีเสื้อ","ผึ้ง"],["ยุง","แมลงวัน"],["ปลาฉลาม","ปลาวาฬ"],["เพนกวิน","แมวน้ำ"],["มือถือ","แท็บเล็ต"],["คอมพิวเตอร์","โทรทัศน์"],["กล้องถ่ายรูป","กล้องถ่ายวิดีโอ"],["หูฟัง","ลำโพง"],["นาฬิกาข้อมือ","นาฬิกาปลุก"],["แว่นตา","แว่นกันแดด"],["ร่ม","เสื้อกันฝน"],["หมวก","ผ้าพันคอ"],["ถุงเท้า","ถุงมือ"],["รองเท้าหนัง","รองเท้าผ้าใบ"],["กระเป๋าเป้","กระเป๋าถือ"],["กุญแจ","คีย์การ์ด"],["แปรงสีฟัน","ยาสีฟัน"],["ผ้าขนหนู","ผ้าเช็ดตัว"],["หมอน","ผ้าห่ม"],["โซฟา","เก้าอี้"],["ตู้เย็น","แอร์"],["เครื่องซักผ้า","เครื่องอบผ้า"],["ลิฟต์","บันไดเลื่อน"],["จักรยาน","รถยนต์ไฟฟ้า"],["รถยนต์","รถมอเตอร์ไซค์"],["รถไฟ","รถไฟความเร็วสูง"],["เครื่องบิน","เฮลิคอปเตอร์"],["เรือ","เรือยอชต์"],["ครู","ผู้อำนวยการโรงเรียน"],["หมอ","พยาบาล"],["ตำรวจ","ยาม"],["พ่อครัว","พนักงานเสิร์ฟ"],["นักร้อง","นักแสดง"],["จิตรกร","ช่างภาพ"],["ว่ายน้ำ","ดำน้ำ"],["วิ่ง","เดินเร็ว"],["บาสเกตบอล","ฟุตบอล"],["ปิงปอง","แบดมินตัน"],["สกี","สเก็ตน้ำแข็ง"],["โยคะ","ไทเก๊ก"],["ตรุษจีน","เทศกาลหยวนเซียว"],["เทศกาลไหว้พระจันทร์","เทศกาลไหว้บ๊ะจ่าง"],["วันเกิด","วันครบรอบ"],["งานแต่งงาน","งานเลี้ยงหมั้น"],["สอบ","สัมภาษณ์งาน"],["ท่องเที่ยว","ไปทำงานต่างจังหวัด"],["ทะเล","ทะเลสาบ"],["ภูเขาสูง","เนินเขา"],["ทะเลทราย","ทุ่งหญ้า"],["ป่า","ป่าไผ่"],["ดวงอาทิตย์","พระจันทร์"],["ดาว","ดาวตก"],["ฝนตก","หิมะตก"],["ไต้ฝุ่น","ฝนตกหนัก"],["นิยาย","การ์ตูน"],["ภาพยนตร์","ละครโทรทัศน์"],["เพลง","เต้นรำ"],["คัดลายมือ","วาดรูป"],["ตะเกียบ","ช้อน"],["ชาม","จาน"],["เตียง","โซฟาเบด"],["พัดลม","พัดลมไอเย็น"]],"truth":["ครั้งล่าสุดที่คุณร้องไห้ เพราะอะไร?","รูปอะไรในมือถือที่คุณลบไม่ลงที่สุด?","เรื่องน่าอายที่สุดที่คุณเคยทำคืออะไร?","คุณเคยแอบชอบใครในวงนี้ไหม? ไม่ต้องบอกชื่อ บอกแค่มีหรือไม่มีก็พอ","การซื้อของตามอารมณ์ชั่ววูบครั้งไหนที่คุณเสียใจที่สุด?","ตอนเด็กคุณกลัวอะไรมากที่สุด? ตอนนี้ยังกลัวอยู่ไหม?","คำโกหกครั้งที่ใหญ่ที่สุดที่คุณเคยพูดคืออะไร?","ถ้าพรุ่งนี้ไม่ต้องไปทำงาน อยากทำอะไรที่สุด?","คุณคิดว่าข้อเสียที่ใหญ่ที่สุดของตัวเองคืออะไร?","ครั้งล่าสุดที่นอนไม่หลับ คุณคิดอะไรอยู่?","คุณเคยแอบอิจฉาใครไหม? อิจฉาเขาเรื่องอะไร?","นิสัยอะไรที่คุณอยากเลิกที่สุด?","เรื่องที่กล้าหาญที่สุดที่คุณเคยทำในชีวิตคืออะไร?","ถ้าพูดกับตัวเองในอดีตได้หนึ่งประโยค คุณจะพูดว่าอะไร?","รักครั้งแรกของคุณเกิดขึ้นเมื่อไหร่? ตอนนี้ยังติดต่อกันอยู่ไหม?","ของขวัญที่แปลกที่สุดที่คุณเคยได้รับคืออะไร?","คุณเกลียดที่สุดเวลาคนอื่นทำอะไรกับคุณ?","ลับ ๆ แล้วคุณมีงานอดิเรกเล็ก ๆ อะไรที่ไม่มีใครรู้?","ครั้งล่าสุดที่ใจสั่น เพราะอะไร?","ถ้าสลับชีวิตกับใครได้หนึ่งวัน อยากสลับกับใคร?","เรื่องอะไรที่คุณกลัวคนอื่นรู้มากที่สุด?","ตอนนี้ในกระเป๋าเงินคุณมีเงินเท่าไหร่? บอกตัวเลขคร่าว ๆ","ที่ไหนที่คุณอยากไปที่สุดแต่ยังไม่ได้ไปสักที?","ความประทับใจแรกที่สุดเพี้ยนของคุณคือกับใครในวงนี้? เล่าให้ฟังว่าตอนนั้นคิดอะไรอยู่","เรื่องเด็ก ๆ ที่สุดที่คุณเคยทำคืออะไร?","ครั้งล่าสุดที่พูดว่า 「ไม่เป็นไร」 ทั้งที่มีเรื่อง คือเมื่อไหร่?","ความฝันของคุณคืออะไร? บอกตอนเด็กหนึ่งอย่าง และตอนนี้หนึ่งอย่าง","ข้อไหนในตัวคุณที่คุณทนไม่ได้ที่สุด?","คุณเคยแอบไปส่องฟีดหรือโพสต์ของใครไหม?","คุณคิดว่าอะไรสำคัญที่สุดในความรัก?","ใครที่คุณอยากขอบคุณที่สุดแต่ไม่เคยพูดออกมา?","ครั้งล่าสุดที่คุณหัวเราะจนหยุดไม่ได้ เป็นเพราะเรื่องอะไร?","มีเรื่องอะไรที่คุณปิดพ่อแม่มานาน? เลือกเรื่องที่พูดได้มาหนึ่งเรื่อง","ถ้าถูกหวยห้าล้าน คุณจะทำอะไรเป็นอย่างแรก?","คุณกลัวการสูญเสียอะไรมากที่สุด?","คุณคิดว่าใครในวงนี้พึ่งพาได้ที่สุด? เพราะอะไร?","ครั้งล่าสุดที่คุณโกรธ เพราะอะไร?","คุณมีนิสัยแปลกอะไรที่คนอื่นทนไม่ได้?","คุณเคยคบมากี่ครั้ง? ครั้งที่นานที่สุดนานแค่ไหน?","ทักษะอะไรที่คุณอยากเรียนให้เก่งที่สุด?","คุณเคยเม้าท์คนในวงนี้ลับหลังไหม? เม้าท์ว่าอะไร?","ครั้งที่โชคดีที่สุดในชีวิตคุณคือเรื่องอะไร?","ตอนนี้ใครที่คุณอยากเจอที่สุด?","คุณคิดว่าอีกไม่กี่ปีข้างหน้าตัวเองจะเป็นยังไง?"],"dare":["เลียนเสียงสัตว์หนึ่งชนิด 3 ครั้ง ให้ทุกคนทาย","อ่านข้อความแจ้งเตือนล่าสุดในมือถือของคุณด้วยน้ำเสียงผู้ประกาศข่าว","เลียนแบบวิธีพูดของคนหนึ่งในวง 10 วินาที ให้ทุกคนทายว่าเป็นใคร","เต้นท่าคิดเอง 10 วินาที ฮัมเพลงเอง","พูดประโยคลิ้นพันกันสามรอบ：「หงเฟิ่งหวง เฟิ่นเฟิ่งหวง หงเฟิ่นเฟิ่งหวง ฮวาเฟิ่งหวง」","ทำท่าตลกสามท่าให้ทุกคนถ่ายรูป","ใช้ก้นเขียนชื่อตัวเองกลางอากาศ","ยืนขาเดียว 30 วินาที","หมุนตัวอยู่กับที่ 5 รอบแล้วเดินเป็นเส้นตรง","พูดลิ้นพันกันหนึ่งประโยคด้วยภาษาถิ่นหรือภาษาต่างประเทศ","อมน้ำไว้หนึ่ง ngụm แล้วฟังทุกคนเล่าเรื่องตลก พ่นออกมาเมื่อไหร่เริ่มใหม่","หลับตาคลำของหนึ่งที่ทุกคนยื่นให้ แล้วทายว่าเป็นอะไร","รินน้ำหรือเครื่องดื่มให้ทุกคนในวงคนละแก้ว แล้วยื่นให้ถึงมือ","ชมทุกคนที่อยู่ในวงคนละหนึ่งประโยค ห้ามซ้ำ","ใช้บทพูดจากละครรักน้ำเน่าพูดสารภาพรักกับเก้าอี้ตัวหนึ่งอย่างลึกซึ้ง","ทำท่าเดินเหมือนหุ่นยนต์วนรอบโต๊ะหนึ่งรอบ ทั้งท่าทางและเสียงต้องเหมือน","เลียนแบบนักพยากรณ์อากาศ รายงานสภาพอากาศคืนนี้","แสดงท่ากินบะหมี่หนึ่งชามแบบไม่มีของจริง 30 วินาที ต้องมีเสียงซู้ดด้วย","ฮัมเพลงหนึ่งเพลงด้วยจมูกให้ทุกคนทายชื่อเพลง","สวมบทผู้ประกาศข่าว รายงานสถานการณ์เกมตานี้ของคืนนี้ 30 วินาที","พูดว่า「ฉันผิดไปแล้ว」ด้วยน้ำเสียงสามแบบ แบบละครั้ง：อ้อน、จริงจัง、น้อยใจ","พูดสุนทรพจน์เป็นทางการแบบซึ้งกินใจให้ทั้งวงฟัง","เลียนแบบเจ้านายดุพนักงาน 30 วินาที ดุเรื่องการเล่นเกมคืนนี้","อ่านชื่อตัวเองย้อนหลัง 3 รอบ อ่านผิดเริ่มใหม่","วางหนังสือบนหัวแล้วเดินวนรอบสนามหนึ่งรอบ ห้ามหล่น","หลับตาย่ำเท้าอยู่กับที่ 30 วินาที ดูว่าจะเบนออกไปไกลแค่ไหน","เลียนเสียงแมวและทำท่าแมวนำโชค 10 วินาที","บอกชื่อผลไม้ 10 ชนิดในลมหายใจเดียว ห้ามซ้ำ ห้ามหยุด","ทำหน้าตาน่าเกลียดที่สุดของคุณ ค้างไว้ 10 วินาที ถ่ายรูปเก็บไว้เป็นหลักฐาน","สามประโยคต่อไปนี้พูดเป็นเพลงทั้งหมด","แพล้งค์ 20 วินาที ทุกคนนับวินาทีพร้อมกัน","สควอต 10 ครั้ง ตอนสควอตให้ตะโกนนับเสียงดัง","วิดพื้น 8 ที ถ้าไม่ไหวเปลี่ยนเป็นวิดพื้นกับกำแพง 12 ที","ร้องท่อนฮุกของเพลงที่ทุกคนรู้จักสักหนึ่งท่อน ใส่อารมณ์ด้วย","ทุบนวดหลังให้คนทางซ้าย 30 วินาที","เขียนชื่อตัวเองด้วยมือข้างที่ไม่ถนัดให้ทุกคนดู","พูดประโยคย้อนหลัง: ทุกคนตั้งโจทย์ แล้วคุณอ่านทั้งประโยคย้อนกลับ","เลือกคนในรายชื่อที่เหมาะสม แล้วส่งข้อความว่า 「คิดถึงนะ」","อ่านคำท้านี้ด้วยน้ำเสียงเว่อร์ที่สุดออกเสียงดังๆ หนึ่งรอบ","เป่ายิ้งฉุบกับคนทางขวา สามเกมชนะสองเกม คนแพ้ทำสควอท 5 ครั้ง","เสิร์ฟเครื่องดื่มหนึ่งแก้วให้ผู้ชนะของคืนนี้ พร้อมโค้งคำนับพูดว่า「เชิญครับลูกพี่」","เลียนแบบอาชีพหนึ่งอาชีพ แสดง 30 วินาทีให้ทุกคนทาย","เล่ามุกแป้กหนึ่งเรื่อง，ถ้าไม่มีใครขำก็เล่าอีกเรื่อง","เดินเลียนแบบเพนกวินวนรอบวงหนึ่งรอบ"],"xj":[["A","ไพ่เลือกคน: คนที่จั่วได้เลือกใครก็ได้ 1 คนให้รับบทลงโทษ"],["2","ไพ่คุณหนู: คนที่จั่วได้จะกลายเป็น「คุณหนู」 หลังจากนั้นไม่ว่าใครถูกลงโทษ คุณหนูต้องร่วมทำด้วยทุกครั้ง จนกว่าจะเจอไพ่ 2 ใบถัดไปแล้วส่งต่อหน้าที่"],["3","เที่ยวสามสวน: คนที่จั่วได้เริ่มด้วย 「ในสวนสัตว์มีอะไร」 แล้วผลัดกันต่อคำ ใครต่อไม่ได้หรือพูดซ้ำต้องรับบทลงโทษ"],["4","จับจมูก: คนที่จับสลากได้ให้แอบจับจมูกตัวเอง คนอื่นจับตาม คนสุดท้ายที่จับจมูกโดนบทลงโทษ"],["5","กล้องถ่ายรูป: คนที่จับได้ตะโกนว่า「กล้องถ่ายรูป」ทุกคนหยุดนิ่ง 3 วินาที ใครขยับก่อนถูกลงโทษ"],["6","ต้นหลิวบิด: คนที่จับได้พูดว่า «ต้นหลิว X ต้นบิด X ครั้ง» แล้วบิด X ครั้ง คนถัดไปเป็น X+1 ถ้าพูดต่อผิดหรือบิดผิดรับบทลงโทษ"],["7","เจอ 7 ให้ผ่าน: เริ่มนับเลขจากคนที่จั่วได้ เจอ 7 และจำนวนที่เป็นทวีคูณของ 7 ต้องตะโกนว่า 「ผ่าน」 ตะโกนผิดรับบทลงโทษ"],["8","ไพ่ห้องน้ำ：เก็บไว้ใช้เอง，ไว้ตอนถึงคิวโดนบทลงโทษของตัวเองจะรอดโทษได้หนึ่งครั้ง。"],["9","ลงโทษตัวเอง：คนที่จับได้โดนบทลงโทษเอง。"],["10","คนบ้า: คนที่จับได้กลายเป็น「คนบ้า」ใครพูดกับเขาต้องได้รับบทลงโทษ จนกว่าจะส่งต่อไพ่ 10 ใบถัดไป"],["J","ฝั่งซ้ายโดนลงโทษ: คนที่อยู่ทางซ้ายมือของผู้ที่จั่วได้จะโดนลงโทษ"],["Q","ขวามือรับบทลงโทษ: คนทางขวามือของคนที่จับได้ต้องรับบทลงโทษ"],["K","ไพ่ราชา: K ใบแรก คนที่จับได้ตั้งกฎให้ทั้งวงหนึ่งข้อ; หลังจากนั้นถ้าจับได้ K อีก คนที่จับได้ต้องทำตามกฎและโดนบทลงโทษสองเท่า"]]}};
//__POOLS_END__

const GAMES = { xj: [2, 10], croc: [2, 10], mine: [1, 10], poker: [2, 6], wd: [3, 10], bomb: [2, 10], dice: [2, 10], tod: [2, 10] };
const LANGS = ["zh", "en", "th"];
const MODES = ["normal", "drink", "adult"];
const TIERS = ["soft", "hot", "xhot"];
const STAKES = [10, 20, 50, 100];
const IDLE_MS = 2 * 3600 * 1000;
const CODE_ABC = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // 去易混 I L O 0 1

function randInt(n) {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] % n;
}
function randStr(len, abc = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") {
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return [...a].map((b) => abc[b % abc.length]).join("");
}
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const pick = (arr) => arr[randInt(arr.length)];
const clampName = (s) => String(s || "").trim().slice(0, 20);
function jsonResp(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
const err = (error, status = 400, extra = {}) => ({ ok: false, error, status, ...extra });

// 日志模板三语（服务端生成，text 按房间语言，zh 中文对照）
const L = {
  zh: {
    joined: "{name} 加入房间", left: "{name} 离开房间", kicked: "{name} 被请出房间", host: "{name} 成为房主",
    started: "游戏开始", over: "本局结束", backLobby: "回到大厅", punish: "{name} 受罚：{text}",
    punishDone: "{name} 完成惩罚 +1 分", punishSkip: "{name} 跳过惩罚", companion: "陪同受罚：",
    miss: "{name} 成为小姐，陪同所有受罚者", psycho: "{name} 成为神经病，谁跟他说话谁受罚",
    toiletUse: "{name} 用厕所牌免罚一次", toiletGet: "{name} 拿到厕所牌，可免罚一次",
    kingRule: "国王规则：{text}", drawCard: "{name} 抽到 {card}", designate: "{name} 指定 {target} 受罚",
    pickLoser: "{name} 判定 {target} 输了", skipLoser: "{name} 跳过判定，无人受罚",
    spoke: "{name} 发言完毕", voteStart: "发言结束，开始投票", eliminated: "{name} 出局，身份是{role}",
    roleCivil: "平民", roleUnder: "卧底", winCivil: "平民获胜，卧底受罚", winUnder: "卧底获胜，平民受罚",
    bid: "{name} 叫 {count} 个 {face}", diceOpen: "{name} 开盅：实际 {actual} 个 {face}，{loser} 受罚",
    guess: "{name} 猜 {n}，范围 {lo}–{hi}", bombHit: "{name} 猜中炸弹 {n}，受罚",
    pressSafe: "{name} 按了 {tooth} 号牙，安全", pressHit: "{name} 按中机关牙，受罚",
    mineHit: "{name} 踩到雷，受罚", mineWin: "安全格全翻开，全员获胜，无惩罚",
    todPick: "转盘选中 {name}", todQuestion: "{name} 的{kind}：{text}", truth: "真心话", dare: "大冒险",
    todDone: "{name} 完成题目", todRefuse: "{name} 拒绝，抽惩罚",
    pokerLook: "{name} 看牌", pokerCall: "{name} 跟注 {amount}", pokerRaise: "{name} 加注到 {stake}，下 {amount}",
    pokerFold: "{name} 弃牌", pokerCompare: "{name} 比牌 {target}，{loser} 弃牌",
    pokerWin: "{name} 赢得奖池 {pot}", pokerLoser: "最小牌 {name} 受罚", topUp: "{name} 筹码补满 1000",
  },
  en: {
    joined: "{name} joined the room", left: "{name} left the room", kicked: "{name} was removed", host: "{name} is now host",
    started: "Game started", over: "Round over", backLobby: "Back to lobby", punish: "{name} takes a forfeit: {text}",
    punishDone: "{name} did the forfeit +1", punishSkip: "{name} skipped the forfeit", companion: "Joining the forfeit: ",
    miss: "{name} is the Miss and joins every forfeit", psycho: "{name} is the Psycho; talk to them and you take a forfeit",
    toiletUse: "{name} used the Toilet card to skip a forfeit", toiletGet: "{name} got a Toilet card (skip one forfeit)",
    kingRule: "King's rule: {text}", drawCard: "{name} drew {card}", designate: "{name} picked {target} for a forfeit",
    pickLoser: "{name} judged {target} the loser", skipLoser: "{name} skipped judging; nobody takes a forfeit",
    spoke: "{name} finished speaking", voteStart: "Speaking done, time to vote", eliminated: "{name} is out; they were {role}",
    roleCivil: "a Civilian", roleUnder: "the Undercover", winCivil: "Civilians win; Undercover takes a forfeit", winUnder: "Undercover wins; Civilians take a forfeit",
    bid: "{name} bid {count} × {face}", diceOpen: "{name} opened: actually {actual} × {face}; {loser} takes a forfeit",
    guess: "{name} guessed {n}; range {lo}–{hi}", bombHit: "{name} hit the bomb {n} and takes a forfeit",
    pressSafe: "{name} pressed tooth {tooth}, safe", pressHit: "{name} hit the trap tooth and takes a forfeit",
    mineHit: "{name} stepped on a mine and takes a forfeit", mineWin: "All safe cells revealed; everyone wins, no forfeit",
    todPick: "The wheel picked {name}", todQuestion: "{name}'s {kind}: {text}", truth: "Truth", dare: "Dare",
    todDone: "{name} finished the prompt", todRefuse: "{name} refused and draws a forfeit",
    pokerLook: "{name} looked at their cards", pokerCall: "{name} called {amount}", pokerRaise: "{name} raised to {stake}, bet {amount}",
    pokerFold: "{name} folded", pokerCompare: "{name} compared with {target}; {loser} folds",
    pokerWin: "{name} won the pot of {pot}", pokerLoser: "Smallest hand {name} takes a forfeit", topUp: "{name}'s chips topped up to 1000",
  },
  th: {
    joined: "{name} เข้าห้องแล้ว", left: "{name} ออกจากห้อง", kicked: "{name} ถูกเชิญออกจากห้อง", host: "{name} เป็นเจ้าของห้องแล้ว",
    started: "เริ่มเกม", over: "จบรอบนี้", backLobby: "กลับไปห้องรอ", punish: "{name} รับบทลงโทษ: {text}",
    punishDone: "{name} ทำบทลงโทษสำเร็จ +1 คะแนน", punishSkip: "{name} ข้ามบทลงโทษ", companion: "ร่วมรับบทลงโทษด้วย: ",
    miss: "{name} เป็นสาวเสิร์ฟ ร่วมรับบทลงโทษทุกครั้ง", psycho: "{name} เป็นคนบ้า ใครคุยด้วยรับบทลงโทษ",
    toiletUse: "{name} ใช้การ์ดห้องน้ำยกเว้นบทลงโทษหนึ่งครั้ง", toiletGet: "{name} ได้การ์ดห้องน้ำ ยกเว้นบทลงโทษได้หนึ่งครั้ง",
    kingRule: "กฎของพระราชา: {text}", drawCard: "{name} จั่วได้ {card}", designate: "{name} ชี้ให้ {target} รับบทลงโทษ",
    pickLoser: "{name} ตัดสินว่า {target} แพ้", skipLoser: "{name} ข้ามการตัดสิน ไม่มีใครรับบทลงโทษ",
    spoke: "{name} พูดจบแล้ว", voteStart: "พูดจบแล้ว เริ่มโหวต", eliminated: "{name} ตกรอบ เป็น{role}",
    roleCivil: "ชาวบ้าน", roleUnder: "สายลับ", winCivil: "ชาวบ้านชนะ สายลับรับบทลงโทษ", winUnder: "สายลับชนะ ชาวบ้านรับบทลงโทษ",
    bid: "{name} เรียก {count} ตัว เลข {face}", diceOpen: "{name} เปิดฝา: มีจริง {actual} ตัว เลข {face}; {loser} รับบทลงโทษ",
    guess: "{name} เดา {n} ช่วง {lo}–{hi}", bombHit: "{name} เดาถูกระเบิด {n} รับบทลงโทษ",
    pressSafe: "{name} กดฟันซี่ {tooth} ปลอดภัย", pressHit: "{name} กดโดนฟันกับดัก รับบทลงโทษ",
    mineHit: "{name} เหยียบกับระเบิด รับบทลงโทษ", mineWin: "เปิดช่องปลอดภัยครบ ทุกคนชนะ ไม่มีบทลงโทษ",
    todPick: "วงล้อเลือก {name}", todQuestion: "{kind}ของ {name}: {text}", truth: "ความจริง", dare: "คำท้า",
    todDone: "{name} ทำโจทย์สำเร็จ", todRefuse: "{name} ปฏิเสธ จั่วบทลงโทษ",
    pokerLook: "{name} ดูไพ่แล้ว", pokerCall: "{name} ตาม {amount}", pokerRaise: "{name} เพิ่มเดิมพันเป็น {stake} ลง {amount}",
    pokerFold: "{name} หมอบ", pokerCompare: "{name} เทียบไพ่กับ {target}; {loser} หมอบ",
    pokerWin: "{name} ชนะกองกลาง {pot}", pokerLoser: "ไพ่เล็กสุด {name} รับบทลงโทษ", topUp: "เติมชิปให้ {name} เป็น 1000",
  },
};
function fmt(tpl, params) {
  return String(tpl || "").replace(/\{(\w+)\}/g, (_, k) => (params && params[k] != null ? String(params[k]) : ""));
}

// 炸金花牌型：豹子>顺金>金花>顺子>对子>散牌；杂色235 只吃豹子；A23 为最小顺（高牌记 3）
function pokerEval(cards) {
  const ranks = cards.map((c) => c.r).sort((a, b) => b - a);
  const flush = cards.every((c) => c.s === cards[0].s);
  const set = [...new Set(ranks)];
  let straightHigh = 0;
  if (set.length === 3) {
    if (ranks[0] - ranks[2] === 2) straightHigh = ranks[0];
    else if (ranks.join() === "14,3,2") straightHigh = 3;
  }
  const is235 = ranks.join() === "5,3,2" && !flush;
  let cat, tie;
  if (set.length === 1) { cat = 6; tie = [ranks[0]]; }
  else if (straightHigh && flush) { cat = 5; tie = [straightHigh]; }
  else if (flush) { cat = 4; tie = ranks; }
  else if (straightHigh) { cat = 3; tie = [straightHigh]; }
  else if (set.length === 2) {
    const pair = ranks.find((r) => ranks.filter((x) => x === r).length === 2);
    cat = 2; tie = [pair, ranks.find((r) => r !== pair)];
  } else { cat = 1; tie = ranks; }
  return { cat, tie, is235, trips: cat === 6 };
}
function pokerCompare(a, b) { // >0 a 大，<0 b 大，0 平
  const ea = pokerEval(a), eb = pokerEval(b);
  if (ea.is235 && eb.trips) return 1;
  if (eb.is235 && ea.trips) return -1;
  if (ea.cat !== eb.cat) return ea.cat - eb.cat;
  for (let i = 0; i < Math.max(ea.tie.length, eb.tie.length); i++) {
    const d = (ea.tie[i] || 0) - (eb.tie[i] || 0);
    if (d) return d;
  }
  return 0;
}
const RANK_LABEL = { 11: "J", 12: "Q", 13: "K", 14: "A" };
const SUIT_LABEL = ["♠", "♥", "♣", "♦"];
const cardLabel = (c) => SUIT_LABEL[c.s] + (RANK_LABEL[c.r] || String(c.r)); // ♠A 格式
function freshDeck() {
  const d = [];
  for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) d.push({ r, s });
  return shuffle(d);
}

class PartyRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.room = null;
    this.loaded = false;
    this.sockets = new Map(); // playerId -> Set<ws>（无 hibernation 时的回退路径）
    this.adultCache = null;   // {zh,en,th} 运行时从 KV 读，不落盘
  }
  async ensure() {
    if (!this.loaded) {
      this.room = (await this.state.storage.get("room")) || null;
      this.loaded = true;
    }
  }
  async save() {
    if (!this.room) return;
    this.room.version++;
    this.room.updatedAt = Date.now();
    this.room.lastActiveAt = Date.now();
    await this.state.storage.put("room", this.room);
    try { await this.state.storage.setAlarm(Date.now() + IDLE_MS); } catch {}
  }
  async alarm() {
    await this.ensure();
    if (!this.room) return;
    if (Date.now() - this.room.lastActiveAt >= IDLE_MS - 1000) {
      this.room = null;
      await this.state.storage.deleteAll();
      this.closeAllSockets();
    } else {
      try { await this.state.storage.setAlarm(this.room.lastActiveAt + IDLE_MS); } catch {}
    }
  }
  closeAllSockets() {
    for (const set of this.sockets.values()) for (const ws of set) { try { ws.close(1000, "room closed"); } catch {} }
    this.sockets.clear();
    if (this.state.getWebSockets) for (const ws of this.state.getWebSockets()) { try { ws.close(1000, "room closed"); } catch {} }
  }

  // ---------- 成人题库（KV 运行时读） ----------
  async loadAdult() {
    if (this.adultCache) return this.adultCache;
    const kv = this.env && this.env.PARTY_KV;
    if (!kv) return null;
    const out = {};
    for (const lang of LANGS) {
      try {
        const raw = await kv.get(lang === "zh" ? "adult-content" : "adult-content-" + lang);
        out[lang] = raw ? JSON.parse(raw) : null;
      } catch { out[lang] = null; }
    }
    if (out.zh || out.en || out.th) this.adultCache = out;
    return this.adultCache;
  }
  adultList(kind) { // kind: punishSoft|punishHot|punishXhot|truthAdult|dareAdult
    const room = this.room;
    const cache = this.adultCache || {};
    const local = cache[room.lang] && cache[room.lang][kind];
    const zhList = cache.zh && cache.zh[kind];
    if (Array.isArray(local) && local.length) {
      const i = randInt(local.length);
      return { text: local[i], zh: room.lang !== "zh" && Array.isArray(zhList) && zhList[i] ? zhList[i] : null };
    }
    if (Array.isArray(zhList) && zhList.length) return { text: pick(zhList), zh: null };
    return null;
  }

  // ---------- 日志 / 惩罚 ----------
  log(key, params = {}) {
    const room = this.room;
    room.log.push({ t: Date.now(), text: fmt(L[room.lang][key] || key, params), zh: fmt(L.zh[key] || key, params) });
    if (room.log.length > 20) room.log = room.log.slice(-20);
  }
  setResult(key, params = {}) {
    if (!this.room.g) return;
    this.room.g.resultText = { text: fmt(L[this.room.lang][key] || key, params), zh: fmt(L.zh[key] || key, params) };
  }
  player(id) { return this.room.players.find((p) => p.id === id) || null; }
  nameOf(id) { const p = this.player(id); return p ? p.name : "?"; }

  drawPunish() {
    const room = this.room, lang = room.lang;
    if (room.mode === "adult") {
      const kind = { soft: "punishSoft", hot: "punishHot", xhot: "punishXhot" }[room.tier] || "punishSoft";
      const hit = this.adultList(kind);
      if (hit) return hit;
      // 成人题库未就绪时回退普通池，避免卡死（start 时已拦截，正常不会走到）
    }
    if (room.mode === "drink") {
      const pool = POOLS[lang].drink, i = randInt(pool.length), d = pool[i];
      return { text: d.text + (d.sub ? "（" + d.sub + "）" : ""), zh: lang === "zh" ? null : POOLS.zh.drink[i].text, glasses: d.glasses };
    }
    const pool = POOLS[lang].normal, i = randInt(pool.length);
    return { text: pool[i], zh: lang === "zh" ? null : POOLS.zh.normal[i] };
  }
  // 入队惩罚：xj 厕所牌自动免罚一次；xj 小姐陪同（受罚者非小姐本人时追加小姐同文案）
  enqueuePunish(playerId, opts = {}) {
    const room = this.room;
    if (!this.player(playerId)) return false;
    if (room.game === "xj" && room.g && !opts.noToilet && (room.g.toilet[playerId] || 0) > 0) {
      room.g.toilet[playerId]--;
      this.log("toiletUse", { name: this.nameOf(playerId) });
      return false;
    }
    const drawn = opts.drawn || this.drawPunish();
    const prefix = opts.companion ? L[room.lang].companion : "";
    const zhPrefix = opts.companion ? L.zh.companion : "";
    room.punishQueue.push({
      playerId, text: prefix + drawn.text,
      zh: room.lang === "zh" ? null : zhPrefix + (drawn.zh || drawn.text),
      ...(drawn.glasses ? { glasses: drawn.glasses } : {}),
    });
    this.log("punish", { name: this.nameOf(playerId), text: drawn.text });
    if (room.game === "xj" && room.g && !opts.companion && room.g.missId && room.g.missId !== playerId && this.player(room.g.missId)) {
      this.enqueuePunish(room.g.missId, { companion: true, drawn });
    }
    return true;
  }
  resumeAfterPunish() {
    const room = this.room, g = room.g;
    if (!g) return;
    if (g.afterPunish === "over") { room.phase = "over"; room.turn = null; this.log("over"); }
    else if (g.afterPunish === "tod-next") this.todPick();
    else if (g.afterPunish === "xj-next") this.xjAdvance();
    g.afterPunish = null;
  }
  finishWithPunish(loserIds) { // 结算型游戏：受罚队列走完进 over
    const room = this.room;
    room.g.afterPunish = "over";
    room.turn = null;
    let queued = false;
    for (const id of loserIds) queued = this.enqueuePunish(id) || queued;
    if (!queued) this.resumeAfterPunish();
  }

  // ---------- state 下发（白名单） ----------
  buildState(viewerId) {
    const room = this.room;
    const cur = room.punishQueue[0] || null;
    return {
      code: room.code, phase: room.phase, game: room.game, mode: room.mode, tier: room.tier,
      lang: room.lang, hostId: room.hostId, version: room.version, updatedAt: room.updatedAt,
      players: room.players.map((p) => ({ id: p.id, name: p.name, online: !!p.online, score: p.score, host: p.id === room.hostId })),
      you: { id: viewerId, secret: this.buildSecret(viewerId) },
      turn: room.turn,
      pub: this.buildPub(),
      punish: cur ? {
        playerId: cur.playerId, name: this.nameOf(cur.playerId), text: cur.text, zh: cur.zh,
        ...(cur.glasses ? { glasses: cur.glasses } : {}),
        canDone: viewerId === cur.playerId || viewerId === room.hostId,
      } : null,
      log: room.log.slice(-20),
    };
  }
  buildSecret(viewerId) {
    const room = this.room, g = room.g;
    if (!g || room.phase === "lobby") return {};
    switch (room.game) {
      case "wd": return g.words[viewerId] ? { word: g.words[viewerId], wordZh: room.lang === "zh" ? null : g.wordsZh[viewerId], zh: room.lang === "zh" ? null : g.wordsZh[viewerId] } : {};
      case "poker": {
        const p = g.p[viewerId];
        if (!p) return {};
        return { looked: p.looked, cards: p.looked ? p.cards.map(cardLabel) : null, cardsDetail: p.looked ? p.cards.map((c) => ({ ...c, label: cardLabel(c) })) : null };
      }
      case "dice": return g.dice[viewerId] ? { dice: [...g.dice[viewerId]] } : {};
      case "xj": return { toilet: g.toilet[viewerId] || 0 };
      default: return {};
    }
  }
  buildPub() {
    const room = this.room, g = room.g;
    const base = {
      settings: { diceFly: room.settings.diceFly, mineDiff: room.settings.mineDiff },
      participants: g ? [...g.order] : [],
      result: g && g.resultText ? g.resultText.text : null,
      resultZh: g && g.resultText ? g.resultText.zh : null,
    };
    if (!g || room.phase === "lobby") return base;
    switch (room.game) {
      case "wd": return { ...base, stage: g.stage, round: g.round, alive: [...g.alive], eliminated: g.eliminated, votedIds: Object.keys(g.votes), voted: Object.keys(g.votes), candidates: g.candidates, reveal: g.reveal };
      case "poker": return {
        ...base, stage: g.stage, pot: g.pot, stake: STAKES[g.stakeIdx], round: g.round, resultObj: g.result,
        seats: g.order.map((id) => ({
          id, chips: this.player(id) ? this.player(id).chips : 0,
          bet: g.p[id].roundBet, totalBet: g.p[id].totalBet,
          folded: g.p[id].folded, looked: g.p[id].looked,
          ...(g.stage === "done" && this.player(id) ? { cards: g.p[id].cards.map(cardLabel) } : {}),
        })),
        players: Object.fromEntries(g.order.map((id) => [id, {
          chips: this.player(id) ? this.player(id).chips : 0,
          folded: g.p[id].folded, looked: g.p[id].looked, roundBet: g.p[id].roundBet, totalBet: g.p[id].totalBet,
        }])),
      };
      case "dice": return { ...base, stage: g.stage, fly: g.fly, bid: g.bid, totalDice: g.order.length * 5, resultObj: g.result, revealed: g.result ? g.dice : null, allDice: g.result ? g.dice : null };
      case "tod": return { ...base, stage: g.stage, currentId: g.currentId, targetId: g.currentId, kind: g.kind, question: g.question ? g.question.text : null, zh: g.question ? g.question.zh : null, glasses: g.question && g.question.glasses ? g.question.glasses : null, questionObj: g.question, round: g.round };
      case "xj": return { ...base, stage: g.stage, deckLeft: g.deck.length - g.deckIdx, remaining: g.deck.length - g.deckIdx, lastCard: g.lastCard ? g.lastCard.label : null, lastCardInfo: g.lastCard, lastBy: g.lastCard ? g.lastCard.playerId : null, missId: g.missId, psychoId: g.psychoId, neuroId: g.psychoId, toiletIds: g.order.filter((id) => (g.toilet[id] || 0) > 0), kingRule: g.kingRule, pending: g.pending };
      case "croc": return { ...base, stage: g.stage, teeth: 13, pressed: [...g.pressed], hitTooth: g.hit };
      case "mine": return {
        ...base, stage: g.stage, rows: g.rows, cols: g.cols, mines: g.minesTotal,
        revealedSafe: g.revealedSafe, safeTotal: g.rows * g.cols - g.minesTotal, hitCell: g.hitCell,
        board: g.board.map((row) => row.map((cell) => {
          if (cell.r) return cell.m ? "X" : cell.n === 0 ? " " : String(cell.n);
          if (g.stage === "done" && cell.m) return "X";
          return cell.f ? "F" : ".";
        }).join("")),
        grid: g.board.map((row) => row.map((cell) => ({
          revealed: !!cell.r, flagged: !!cell.f,
          count: cell.r && !cell.m ? cell.n : null,
          ...((cell.r || g.stage === "done") ? { mine: !!cell.m } : {}),
        }))),
      };
      case "bomb": return { ...base, stage: g.stage, lo: g.lo, hi: g.hi, low: g.lo, high: g.hi, guesses: g.guesses, lastGuess: g.guesses.length ? g.guesses[g.guesses.length - 1].n : null, lastBy: g.guesses.length ? g.guesses[g.guesses.length - 1].playerId : null, bomb: g.stage === "done" ? g.n : null };
      default: return base;
    }
  }
  broadcast() {
    if (!this.room) return;
    if (this.state.getWebSockets) {
      for (const ws of this.state.getWebSockets()) {
        let pid = null;
        try { pid = ws.deserializeAttachment && ws.deserializeAttachment().playerId; } catch {}
        if (pid && this.player(pid)) { try { ws.send(JSON.stringify({ state: this.buildState(pid) })); } catch {} }
      }
    }
    for (const [pid, set] of this.sockets) {
      if (!this.player(pid)) continue;
      const msg = JSON.stringify({ state: this.buildState(pid) });
      for (const ws of set) { try { ws.send(msg); } catch {} }
    }
  }

  // ---------- 玩家进出 ----------
  addPlayer(name) {
    const room = this.room;
    const p = { id: randStr(10), name, token: randStr(28), online: true, score: 0, chips: 1000, joinedAt: Date.now() };
    room.players.push(p);
    if (!room.hostId) room.hostId = p.id;
    this.log("joined", { name });
    return p;
  }
  transferHost() {
    const room = this.room;
    if (room.hostId && this.player(room.hostId)) return;
    const next = room.players.find((p) => p.online) || room.players[0] || null;
    room.hostId = next ? next.id : null;
    if (next) this.log("host", { name: next.name });
  }
  removePlayer(id, kicked) {
    const room = this.room, g = room.g;
    const p = this.player(id);
    if (!p) return;
    this.log(kicked ? "kicked" : "left", { name: p.name });
    room.players = room.players.filter((x) => x.id !== id);
    room.punishQueue = room.punishQueue.filter((x) => x.playerId !== id);
    if (room.hostId === id) { room.hostId = null; this.transferHost(); }
    const set = this.sockets.get(id);
    if (set) { for (const ws of set) { try { ws.close(1000, "removed"); } catch {} } this.sockets.delete(id); }
    if (!g || room.phase !== "playing" || !g.order.includes(id)) {
      if (room.turn === id) room.turn = null;
      return;
    }
    const idx = g.order.indexOf(id);
    g.order.splice(idx, 1);
    const nextId = g.order.length ? g.order[idx % g.order.length] : null;
    if (room.game === "poker" && g.p[id]) { g.p[id].folded = true; g.p[id].left = true; }
    if (room.game === "wd") {
      g.alive = g.alive.filter((x) => x !== id);
      delete g.votes[id];
      for (const k of Object.keys(g.votes)) if (g.votes[k] === id) delete g.votes[k];
      if (g.speakIdx > idx) g.speakIdx--;
    }
    if (room.game === "dice" && g.bid && g.bid.playerId === id) g.bid = null;
    if (room.game === "xj") {
      if (g.missId === id) g.missId = null;
      if (g.psychoId === id) g.psychoId = null;
      if (g.pending && g.pending.playerId === id) { g.pending = null; g.stage = "draw"; }
    }
    if (room.turn === id) room.turn = nextId;
    // 关键局面补结算，避免卡死
    if (room.game === "poker") this.pokerMaybeSettle();
    else if (room.game === "wd" && g.stage !== "done") this.wdCheckEnd();
    else if (room.game === "tod" && g.currentId === id && !room.punishQueue.length) this.todPick();
    else if (!g.order.length) { room.phase = "lobby"; room.g = null; room.turn = null; }
    if (!room.punishQueue.length && g.afterPunish) this.resumeAfterPunish();
  }

  // ---------- 内部 HTTP 路由（只经 handleRoomRequest 进入，_auth 由路由层注入） ----------
  async fetch(request) {
    await this.ensure();
    const url = new URL(request.url);
    const path = url.pathname;
    let body = {};
    if (request.method === "POST") { try { body = await request.json(); } catch {} }
    const auth = body._auth || {};

    if (path === "/create") {
      if (this.room) return jsonResp({ ok: false, error: "code-conflict" }, 409);
      this.room = {
        code: body.code, lang: body.lang, game: body.game, mode: body.mode, tier: body.tier || "soft",
        hostId: null, phase: "lobby", version: 0, createdAt: Date.now(), updatedAt: Date.now(), lastActiveAt: Date.now(),
        players: [], turn: null, g: null, punishQueue: [], log: [],
        settings: { diceFly: true, mineDiff: 9 },
      };
      const host = this.addPlayer(body.name);
      await this.save();
      return jsonResp({ ok: true, code: this.room.code, playerId: host.id, token: host.token, state: this.buildState(host.id) });
    }
    if (!this.room) return jsonResp({ ok: false, error: "room-not-found" }, 404);
    const room = this.room;

    if (path === "/join") {
      if ((room.mode === "adult" || room.mode === "drink") && body.confirm !== true)
        return jsonResp({ ok: false, error: "need-confirm", mode: room.mode }, 403);
      if (auth.cleanMode && room.mode !== "normal")
        return jsonResp({ ok: false, error: "clean" }, 403);
      if (room.players.length >= 10) return jsonResp({ ok: false, error: "room-full" }, 403);
      const p = this.addPlayer(body.name);
      await this.save(); this.broadcast();
      return jsonResp({ ok: true, code: room.code, playerId: p.id, token: p.token, state: this.buildState(p.id) });
    }

    const token = path === "/ws" || path === "/state" ? url.searchParams.get("token") : body.token;
    const me = room.players.find((p) => p.token === token);
    if (!me) return jsonResp({ ok: false, error: "bad-token" }, 403);

    if (path === "/state") {
      if (!me.online) { me.online = true; await this.save(); this.broadcast(); }
      return jsonResp({ ok: true, state: this.buildState(me.id) });
    }
    if (path === "/ws") return this.handleWs(request, me);
    if (path === "/action") {
      me.online = true;
      const res = await this.doAction(me, body.action || {}, auth);
      if (!res.ok) return jsonResp({ ok: false, error: res.error }, res.status || 400);
      if (res.dissolved) return jsonResp({ ok: true, dissolved: true, state: null });
      await this.save(); this.broadcast();
      return jsonResp({ ok: true, state: this.buildState(me.id) });
    }
    return jsonResp({ ok: false, error: "not-found" }, 404);
  }

  async handleWs(request, me) {
    if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket")
      return jsonResp({ ok: false, error: "need-websocket" }, 426);
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    me.online = true;
    await this.save();
    const onMessage = async (ev) => {
      let msg = {};
      try { msg = JSON.parse(typeof ev.data === "string" ? ev.data : ""); } catch {}
      if (!msg.action) return;
      await this.ensure();
      if (!this.room) return;
      const player = this.player(me.id);
      if (!player) { try { server.send(JSON.stringify({ ok: false, error: "bad-token" })); } catch {} return; }
      const res = await this.doAction(player, msg.action, msg._auth || {});
      if (!res.ok) { try { server.send(JSON.stringify({ ok: false, error: res.error })); } catch {} return; }
      if (res.dissolved) return;
      await this.save(); this.broadcast();
    };
    const onClose = async () => {
      const set = this.sockets.get(me.id);
      if (set) { set.delete(server); if (!set.size) this.sockets.delete(me.id); }
      await this.ensure();
      if (this.room && this.player(me.id) && !this.hasSocket(me.id)) {
        this.player(me.id).online = false;
        await this.save(); this.broadcast();
      }
    };
    if (this.state.acceptWebSocket) {
      this.state.acceptWebSocket(server); // hibernation: 运行时回调 webSocketMessage/webSocketClose
      try { server.serializeAttachment({ playerId: me.id }); } catch {}
    } else {
      server.accept();
      if (!this.sockets.has(me.id)) this.sockets.set(me.id, new Set());
      this.sockets.get(me.id).add(server);
      server.addEventListener("message", onMessage);
      server.addEventListener("close", onClose);
    }
    try { server.send(JSON.stringify({ state: this.buildState(me.id) })); } catch {}
    this.broadcast();
    try {
      return new Response(null, { status: 101, webSocket: client });
    } catch {
      return { status: 101, webSocket: client }; // Node 本地测试回退（Workers 走上面）
    }
  }
  hasSocket(playerId) {
    if (this.sockets.get(playerId) && this.sockets.get(playerId).size) return true;
    if (this.state.getWebSockets) {
      for (const ws of this.state.getWebSockets()) {
        try { if (ws.deserializeAttachment().playerId === playerId) return true; } catch {}
      }
    }
    return false;
  }
  // hibernation 回调（acceptWebSocket 路径下运行时调用；与 addEventListener 二选一均可，重复绑定无害需防重）
  async webSocketMessage(ws, message) {
    await this.ensure();
    if (!this.room) return;
    let pid = null;
    try { pid = ws.deserializeAttachment().playerId; } catch {}
    const player = pid && this.player(pid);
    if (!player) return;
    let msg = {};
    try { msg = JSON.parse(message); } catch {}
    if (!msg.action) return;
    const res = await this.doAction(player, msg.action, {});
    if (!res.ok) { try { ws.send(JSON.stringify({ ok: false, error: res.error })); } catch {} return; }
    if (!res.dissolved) { await this.save(); this.broadcast(); }
  }
  async webSocketClose(ws) {
    await this.ensure();
    if (!this.room) return;
    let pid = null;
    try { pid = ws.deserializeAttachment().playerId; } catch {}
    if (pid && this.player(pid) && !this.hasSocket(pid)) {
      this.player(pid).online = false;
      await this.save(); this.broadcast();
    }
  }

  // ---------- 动作分发 ----------
  async effectiveClean(auth) {
    if (typeof auth.cleanMode === "boolean") return auth.cleanMode;
    try { return !!(this.env && this.env.PARTY_KV) && (await this.env.PARTY_KV.get("clean-mode")) === "1"; } catch { return false; }
  }
  async doAction(me, action, auth = {}) {
    const room = this.room;
    const type = action && action.type;
    if (!type) return err("bad-action");
    if (room.mode === "adult") await this.loadAdult();
    const isHost = me.id === room.hostId;
    const hostOnly = ["setGame", "setMode", "start", "kick", "dissolve", "again", "backLobby", "setDiceFly", "setMineDiff"];
    if (hostOnly.includes(type) && !isHost) return err("host-only", 403);
    if (room.punishQueue.length && !["punishDone", "punishSkip", "leave", "backLobby", "dissolve", "kick"].includes(type))
      return err("punish-pending", 409);

    switch (type) {
      case "leave": this.removePlayer(me.id, false); return { ok: true };
      case "kick": {
        if (action.playerId === me.id) return err("cannot-kick-self");
        if (!this.player(action.playerId)) return err("no-such-player", 404);
        this.removePlayer(action.playerId, true); return { ok: true };
      }
      case "dissolve": {
        this.broadcastDissolved();
        this.room = null;
        await this.state.storage.deleteAll();
        this.closeAllSockets();
        return { ok: true, dissolved: true };
      }
      case "backLobby": {
        room.phase = "lobby"; room.g = null; room.turn = null; room.punishQueue = [];
        this.log("backLobby"); return { ok: true };
      }
      case "setGame": {
        if (room.phase === "playing") return err("playing", 409);
        if (!GAMES[action.game]) return err("bad-game");
        room.game = action.game; room.phase = "lobby"; room.g = null; room.turn = null; room.punishQueue = [];
        return { ok: true };
      }
      case "setMode": {
        if (room.phase === "playing") return err("playing", 409);
        const mode = action.mode, tier = TIERS.includes(action.tier) ? action.tier : "soft";
        if (!MODES.includes(mode)) return err("bad-mode");
        if (await this.effectiveClean(auth) && mode !== "normal") return err("clean", 403);
        if ((mode === "drink" || mode === "adult") && action.confirm !== true) return err("need-confirm", 403, {});
        if (mode === "adult" && !auth.adultVerified) return err("adult-not-verified", 403);
        room.mode = mode; room.tier = tier;
        if (mode === "adult") await this.loadAdult();
        return { ok: true };
      }
      case "setDiceFly": {
        if (room.phase === "playing") return err("playing", 409);
        room.settings.diceFly = action.fly !== false; return { ok: true };
      }
      case "setMineDiff": {
        if (room.phase === "playing") return err("playing", 409);
        room.settings.mineDiff = Number(action.diff) === 12 ? 12 : 9; return { ok: true };
      }
      case "start": case "again": {
        if (type === "start" && room.phase === "playing") return err("playing", 409);
        if (type === "again" && room.phase !== "over") return err("not-over", 409);
        if (await this.effectiveClean(auth) && room.mode !== "normal") return err("clean", 403);
        return this.startGame();
      }
      case "punishDone": case "punishSkip": {
        const cur = room.punishQueue[0];
        if (!cur) return err("no-punish", 409);
        if (me.id !== cur.playerId && !isHost) return err("punish-not-yours", 403);
        room.punishQueue.shift();
        if (type === "punishDone") {
          const p = this.player(cur.playerId);
          if (p) p.score++;
          this.log("punishDone", { name: this.nameOf(cur.playerId) });
        } else this.log("punishSkip", { name: this.nameOf(cur.playerId) });
        if (!room.punishQueue.length) this.resumeAfterPunish();
        return { ok: true };
      }
    }
    if (room.phase !== "playing" || !room.g) return err("not-playing", 409);
    if (!room.g.order.includes(me.id)) return err("not-in-game", 403);
    switch (room.game) {
      case "wd": return this.actWd(me, action);
      case "poker": return this.actPoker(me, action);
      case "dice": return this.actDice(me, action);
      case "tod": return this.actTod(me, action);
      case "xj": return this.actXj(me, action);
      case "croc": return this.actCroc(me, action);
      case "mine": return this.actMine(me, action);
      case "bomb": return this.actBomb(me, action);
    }
    return err("bad-action");
  }
  broadcastDissolved() {
    const msg = JSON.stringify({ dissolved: true });
    if (this.state.getWebSockets) for (const ws of this.state.getWebSockets()) { try { ws.send(msg); } catch {} }
    for (const set of this.sockets.values()) for (const ws of set) { try { ws.send(msg); } catch {} }
  }
  nextInOrder(order, currentId, filter) {
    if (!order.length) return null;
    let i = order.indexOf(currentId);
    for (let k = 0; k < order.length; k++) {
      i = (i + 1) % order.length;
      if (!filter || filter(order[i])) return order[i];
    }
    return null;
  }
  requireTurn(me) { return this.room.turn === me.id ? null : err("not-your-turn", 409); }

  // ---------- 开局 ----------
  startGame() {
    const room = this.room;
    const [min, max] = GAMES[room.game];
    const order = room.players.map((p) => p.id);
    if (order.length < min) return err("need-more-players", 409);
    if (order.length > max) return err("too-many-players", 409);
    room.phase = "playing"; room.punishQueue = []; room.turn = null;
    const g = { order, stage: "play", afterPunish: null };
    room.g = g;
    this.log("started");
    switch (room.game) {
      case "wd": {
        const pairIdx = randInt(POOLS.zh.wd.length);
        const flip = randInt(2) === 1;
        const civilZh = POOLS.zh.wd[pairIdx][flip ? 1 : 0], underZh = POOLS.zh.wd[pairIdx][flip ? 0 : 1];
        const civil = POOLS[room.lang].wd[pairIdx][flip ? 1 : 0], under = POOLS[room.lang].wd[pairIdx][flip ? 0 : 1];
        const underCount = order.length >= 7 ? 2 : 1;
        const unders = new Set(shuffle(order).slice(0, underCount));
        g.alive = [...order]; g.roles = {}; g.words = {}; g.wordsZh = {};
        for (const id of order) {
          g.roles[id] = unders.has(id) ? "under" : "civil";
          g.words[id] = unders.has(id) ? under : civil;
          g.wordsZh[id] = unders.has(id) ? underZh : civilZh;
        }
        g.stage = "speak"; g.speakIdx = 0; g.votes = {}; g.voteRound = 0; g.candidates = null;
        g.eliminated = []; g.round = 1; g.reveal = null;
        room.turn = g.alive[0];
        break;
      }
      case "poker": {
        const deck = freshDeck();
        g.p = {}; g.pot = 0; g.stakeIdx = 0; g.round = 1; g.stage = "bet"; g.result = null;
        order.forEach((id, i) => {
          const p = this.player(id);
          if (p.chips < 10) { p.chips = 1000; this.log("topUp", { name: p.name }); }
          p.chips -= 10; g.pot += 10;
          g.p[id] = { cards: deck.slice(i * 3, i * 3 + 3), looked: false, folded: false, roundBet: 0, totalBet: 10, acted: false, left: false };
        });
        room.turn = order[0];
        break;
      }
      case "dice": {
        g.dice = {}; g.bid = null; g.stage = "bid"; g.result = null; g.fly = room.settings.diceFly;
        for (const id of order) g.dice[id] = Array.from({ length: 5 }, () => randInt(6) + 1);
        room.turn = order[0];
        break;
      }
      case "tod": {
        g.stage = "choose"; g.currentId = null; g.kind = null; g.question = null;
        g.usedTruth = []; g.usedDare = []; g.round = 0; g.lastId = null;
        this.todPick();
        break;
      }
      case "xj": {
        g.deck = freshDeck(); g.deckIdx = 0; g.lastCard = null;
        g.missId = null; g.psychoId = null; g.kingRule = null; g.kingSeen = false;
        g.toilet = {}; g.pending = null; g.stage = "draw";
        room.turn = order[0];
        break;
      }
      case "croc": {
        g.trap = randInt(13); g.pressed = []; g.hit = null; g.stage = "press";
        room.turn = order[0];
        break;
      }
      case "mine": {
        const size = room.settings.mineDiff === 12 ? 12 : 9;
        g.rows = size; g.cols = size; g.minesTotal = size === 12 ? 24 : 10;
        g.mines = null; g.revealedSafe = 0; g.hitCell = null; g.stage = "dig";
        g.board = Array.from({ length: size }, () => Array.from({ length: size }, () => ({ r: false, f: false, n: 0, m: false })));
        room.turn = order[0];
        break;
      }
      case "bomb": {
        g.n = randInt(100) + 1; g.lo = 1; g.hi = 100; g.guesses = []; g.stage = "guess";
        room.turn = order[0];
        break;
      }
    }
    return { ok: true };
  }

  // ---------- 卧底 ----------
  actWd(me, action) {
    const room = this.room, g = room.g;
    if (action.type === "speakDone") {
      if (g.stage !== "speak") return err("bad-stage", 409);
      const t = this.requireTurn(me); if (t) return t;
      this.log("spoke", { name: me.name });
      g.speakIdx++;
      if (g.speakIdx >= g.alive.length) {
        g.stage = "vote"; g.votes = {}; g.voteRound = 0; g.candidates = null; room.turn = null;
        this.log("voteStart");
      } else room.turn = g.alive[g.speakIdx];
      return { ok: true };
    }
    if (action.type === "vote") {
      if (g.stage !== "vote") return err("bad-stage", 409);
      if (!g.alive.includes(me.id)) return err("eliminated", 403);
      if (g.votes[me.id]) return err("already-voted", 409);
      const target = action.targetId;
      if (!g.alive.includes(target)) return err("bad-target");
      if (target === me.id) return err("cannot-vote-self");
      if (g.candidates && !g.candidates.includes(target)) return err("bad-target");
      g.votes[me.id] = target;
      if (Object.keys(g.votes).length < g.alive.length) return { ok: true };
      const tally = {};
      for (const v of Object.values(g.votes)) tally[v] = (tally[v] || 0) + 1;
      const max = Math.max(...Object.values(tally));
      const top = Object.keys(tally).filter((id) => tally[id] === max);
      if (top.length > 1 && g.voteRound === 0) {
        g.voteRound = 1; g.candidates = top; g.votes = {};
        return { ok: true };
      }
      const outId = top.length === 1 ? top[0] : pick(top);
      g.alive = g.alive.filter((id) => id !== outId);
      g.eliminated.push({ id: outId, name: this.nameOf(outId), role: g.roles[outId] });
      this.log("eliminated", { name: this.nameOf(outId), role: L[room.lang][g.roles[outId] === "under" ? "roleUnder" : "roleCivil"] });
      g.votes = {}; g.candidates = null; g.voteRound = 0;
      if (!this.wdCheckEnd()) {
        g.stage = "speak"; g.speakIdx = 0; g.round++;
        room.turn = g.alive[0];
      }
      return { ok: true };
    }
    return err("bad-action");
  }
  wdCheckEnd() {
    const room = this.room, g = room.g;
    if (!g || g.stage === "done") return true;
    const underAlive = g.alive.filter((id) => g.roles[id] === "under");
    let losers = null;
    if (underAlive.length === 0) { losers = g.order.filter((id) => g.roles[id] === "under" && this.player(id)); this.log("winCivil"); this.setResult("winCivil"); }
    else if (g.alive.length <= 2) { losers = g.order.filter((id) => g.roles[id] === "civil" && this.player(id)); this.log("winUnder"); this.setResult("winUnder"); }
    if (!losers) return false;
    g.stage = "done"; room.turn = null;
    g.reveal = Object.fromEntries(g.order.map((id) => [id, { role: g.roles[id], word: g.words[id], zh: room.lang === "zh" ? null : g.wordsZh[id] }]));
    this.finishWithPunish(losers);
    return true;
  }

  // ---------- 炸金花 ----------
  pokerActive() { const g = this.room.g; return g.order.filter((id) => !g.p[id].folded); }
  pokerPay(me, amount) {
    const room = this.room, g = room.g, p = this.player(me.id);
    const pay = Math.min(p.chips, amount);
    p.chips -= pay; g.pot += pay;
    g.p[me.id].roundBet += pay; g.p[me.id].totalBet += pay;
    return pay;
  }
  pokerDue(id) { const g = this.room.g; return STAKES[g.stakeIdx] * (g.p[id].looked ? 2 : 1); }
  actPoker(me, action) {
    const room = this.room, g = room.g;
    if (g.stage !== "bet") return err("bad-stage", 409);
    if (g.p[me.id].folded) return err("folded", 403);
    if (action.type === "look") { // 看牌不占轮次，任何未弃牌者可看
      if (!g.p[me.id].looked) { g.p[me.id].looked = true; this.log("pokerLook", { name: me.name }); }
      return { ok: true };
    }
    const t = this.requireTurn(me); if (t) return t;
    if (action.type === "fold") {
      g.p[me.id].folded = true; g.p[me.id].acted = true;
      this.log("pokerFold", { name: me.name });
    } else if (action.type === "call") {
      const pay = this.pokerPay(me, this.pokerDue(me.id));
      g.p[me.id].acted = true;
      this.log("pokerCall", { name: me.name, amount: pay });
    } else if (action.type === "raise") {
      if (g.stakeIdx >= STAKES.length - 1) return err("max-stake", 409);
      g.stakeIdx++;
      const pay = this.pokerPay(me, this.pokerDue(me.id));
      for (const id of this.pokerActive()) g.p[id].acted = id === me.id;
      this.log("pokerRaise", { name: me.name, stake: STAKES[g.stakeIdx], amount: pay });
    } else if (action.type === "compare") {
      const target = action.targetId;
      if (!target || target === me.id || !g.p[target] || g.p[target].folded) return err("bad-target");
      this.pokerPay(me, this.pokerDue(me.id));
      g.p[me.id].acted = true;
      const cmp = pokerCompare(g.p[me.id].cards, g.p[target].cards);
      const loserId = cmp > 0 ? target : me.id; // 平局发起者输
      g.p[loserId].folded = true;
      this.log("pokerCompare", { name: me.name, target: this.nameOf(target), loser: this.nameOf(loserId) });
    } else if (action.type === "open") {
      if (this.pokerActive().length !== 2 && g.round < 4) return err("cannot-open", 409);
      this.pokerPay(me, this.pokerDue(me.id));
      g.p[me.id].acted = true;
      this.pokerSettle();
      return { ok: true };
    } else return err("bad-action");
    this.pokerAdvance(me.id);
    return { ok: true };
  }
  pokerAdvance(fromId) {
    const room = this.room, g = room.g;
    if (this.pokerMaybeSettle()) return;
    const active = this.pokerActive();
    if (active.every((id) => g.p[id].acted)) {
      if (g.round >= 4) { this.pokerSettle(); return; }
      g.round++;
      for (const id of active) { g.p[id].acted = false; g.p[id].roundBet = 0; }
      room.turn = active[0];
    } else {
      room.turn = this.nextInOrder(g.order, fromId, (id) => !g.p[id].folded && !g.p[id].acted)
        || this.nextInOrder(g.order, fromId, (id) => !g.p[id].folded);
    }
  }
  pokerMaybeSettle() {
    const g = this.room.g;
    if (!g || g.stage !== "bet") return true;
    if (this.pokerActive().length <= 1) { this.pokerSettle(); return true; }
    return false;
  }
  pokerSettle() {
    const room = this.room, g = room.g;
    if (g.stage === "done") return;
    g.stage = "done"; room.turn = null;
    const active = this.pokerActive();
    let winners = active.length ? [active[0]] : [];
    for (const id of active.slice(1)) {
      const cmp = pokerCompare(g.p[id].cards, g.p[winners[0]].cards);
      if (cmp > 0) winners = [id]; else if (cmp === 0) winners.push(id);
    }
    const share = winners.length ? Math.floor(g.pot / winners.length) : 0;
    for (const id of winners) if (this.player(id)) this.player(id).chips += share;
    // 最小牌（非赢家、仍在房内，含弃牌者）受罚；全员并列则无人受罚
    const dealt = g.order.filter((id) => this.player(id) && !winners.includes(id));
    let loserId = null;
    for (const id of dealt) if (!loserId || pokerCompare(g.p[id].cards, g.p[loserId].cards) < 0) loserId = id;
    if (loserId && winners.length && pokerCompare(g.p[loserId].cards, g.p[winners[0]].cards) === 0) loserId = null;
    g.result = {
      winnerIds: winners, pot: g.pot, loserId,
      hands: Object.fromEntries(g.order.filter((id) => this.player(id)).map((id) => [id, g.p[id].cards.map(cardLabel)])),
    };
    for (const id of winners) this.log("pokerWin", { name: this.nameOf(id), pot: g.pot });
    if (winners.length) this.setResult("pokerWin", { name: winners.map((id) => this.nameOf(id)).join("、"), pot: g.pot });
    if (loserId) this.log("pokerLoser", { name: this.nameOf(loserId) });
    this.finishWithPunish(loserId ? [loserId] : []);
  }

  // ---------- 吹牛 ----------
  actDice(me, action) {
    const room = this.room, g = room.g;
    if (g.stage !== "bid") return err("bad-stage", 409);
    const t = this.requireTurn(me); if (t) return t;
    if (action.type === "bid") {
      const count = Math.floor(Number(action.count)), face = Math.floor(Number(action.face));
      if (!(face >= 1 && face <= 6)) return err("bad-face");
      if (!(count >= 1 && count <= g.order.length * 5)) return err("bad-count");
      if (!g.bid && count < g.order.length) return err("first-bid-too-small", 409);
      if (g.bid && !(count > g.bid.count || (count === g.bid.count && face > g.bid.face))) return err("bid-must-increase", 409);
      g.bid = { playerId: me.id, count, face };
      this.log("bid", { name: me.name, count, face });
      room.turn = this.nextInOrder(g.order, me.id);
      return { ok: true };
    }
    if (action.type === "open") {
      if (!g.bid) return err("no-bid", 409);
      if (g.bid.playerId === me.id) return err("cannot-open-own-bid", 409);
      const { count, face, playerId: bidderId } = g.bid;
      let actual = 0;
      for (const id of g.order) for (const d of g.dice[id] || []) {
        if (d === face || (g.fly && face !== 1 && d === 1)) actual++;
      }
      const loserId = actual >= count ? me.id : bidderId;
      g.stage = "done"; room.turn = null;
      g.result = { openerId: me.id, bidderId, count, face, actual, loserId };
      this.log("diceOpen", { name: me.name, actual, face, loser: this.nameOf(loserId) });
      this.setResult("diceOpen", { name: me.name, actual, face, loser: this.nameOf(loserId) });
      this.finishWithPunish([loserId]);
      return { ok: true };
    }
    return err("bad-action");
  }

  // ---------- 真心话大冒险 ----------
  todPick() {
    const room = this.room, g = room.g;
    const pool = g.order.filter((id) => this.player(id));
    if (!pool.length) { room.phase = "lobby"; room.g = null; room.turn = null; return; }
    const candidates = pool.length > 1 ? pool.filter((id) => id !== g.lastId) : pool;
    g.currentId = pick(candidates);
    g.lastId = g.currentId;
    g.stage = "choose"; g.kind = null; g.question = null; g.round++;
    room.turn = g.currentId;
    this.log("todPick", { name: this.nameOf(g.currentId) });
  }
  todDrawQuestion(kind) {
    const room = this.room, g = room.g, lang = room.lang;
    if (room.mode === "adult") {
      const hit = this.adultList(kind === "truth" ? "truthAdult" : "dareAdult");
      if (hit) return hit;
    }
    if (room.mode === "drink" && kind === "dare") {
      const pool = POOLS[lang].drink, i = randInt(pool.length);
      return { text: pool[i].text, zh: lang === "zh" ? null : POOLS.zh.drink[i].text, glasses: pool[i].glasses };
    }
    const pool = POOLS[lang][kind];
    const used = kind === "truth" ? g.usedTruth : g.usedDare;
    let avail = pool.map((_, i) => i).filter((i) => !used.includes(i));
    if (!avail.length) { used.length = 0; avail = pool.map((_, i) => i); }
    const i = pick(avail);
    used.push(i);
    return { text: pool[i], zh: lang === "zh" ? null : POOLS.zh[kind][i] };
  }
  actTod(me, action) {
    const room = this.room, g = room.g;
    if (me.id !== g.currentId) return err("not-your-turn", 409);
    if (action.type === "choose") {
      if (g.stage !== "choose") return err("bad-stage", 409);
      if (!["truth", "dare"].includes(action.kind)) return err("bad-kind");
      g.kind = action.kind;
      g.question = this.todDrawQuestion(action.kind);
      g.stage = "answer";
      this.log("todQuestion", { name: me.name, kind: L[room.lang][action.kind], text: g.question.text });
      return { ok: true };
    }
    if (g.stage !== "answer") return err("bad-stage", 409);
    if (action.type === "reroll") {
      g.question = this.todDrawQuestion(g.kind);
      this.log("todQuestion", { name: me.name, kind: L[room.lang][g.kind], text: g.question.text });
      return { ok: true };
    }
    if (action.type === "done") {
      this.log("todDone", { name: me.name });
      this.todPick();
      return { ok: true };
    }
    if (action.type === "refuse") {
      this.log("todRefuse", { name: me.name });
      g.stage = "punish"; g.afterPunish = "tod-next"; room.turn = null;
      if (!this.enqueuePunish(me.id)) this.resumeAfterPunish();
      return { ok: true };
    }
    return err("bad-action");
  }

  // ---------- 小姐牌 ----------
  xjAdvance() {
    const room = this.room, g = room.g;
    if (g.deckIdx >= g.deck.length) {
      g.stage = "done"; room.phase = "over"; room.turn = null; this.log("over"); this.setResult("over");
      return;
    }
    g.stage = "draw";
    room.turn = this.nextInOrder(g.order, room.turn || g.order[g.order.length - 1]);
  }
  xjPunishThenAdvance(loserIds) {
    const room = this.room, g = room.g;
    g.stage = "punish"; g.afterPunish = "xj-next";
    let queued = false;
    for (const id of loserIds) queued = this.enqueuePunish(id) || queued;
    if (!queued) this.resumeAfterPunish();
  }
  actXj(me, action) {
    const room = this.room, g = room.g;
    if (action.type === "draw") {
      if (g.stage !== "draw" || g.pending) return err("bad-stage", 409);
      const t = this.requireTurn(me); if (t) return t;
      if (g.deckIdx >= g.deck.length) return err("deck-empty", 409);
      const card = g.deck[g.deckIdx++];
      const rank = RANK_LABEL[card.r] || String(card.r);
      const ruleIdx = POOLS.zh.xj.findIndex(([r]) => r === rank);
      g.lastCard = {
        playerId: me.id, rank, suit: card.s, label: cardLabel(card),
        rule: POOLS[room.lang].xj[ruleIdx][1], zh: room.lang === "zh" ? null : POOLS.zh.xj[ruleIdx][1],
      };
      this.log("drawCard", { name: me.name, card: cardLabel(card) });
      const idx = g.order.indexOf(me.id);
      const left = g.order[(idx + 1) % g.order.length];   // 左手边 = 顺序下一位
      const right = g.order[(idx - 1 + g.order.length) % g.order.length];
      switch (rank) {
        case "A": g.pending = { type: "designate", playerId: me.id }; g.stage = "pending"; break;
        case "2": g.missId = me.id; this.log("miss", { name: me.name }); this.xjAdvance(); break;
        case "3": case "4": case "5": case "6": case "7":
          g.pending = { type: "pickLoser", playerId: me.id }; g.stage = "pending"; break;
        case "8": g.toilet[me.id] = (g.toilet[me.id] || 0) + 1; this.log("toiletGet", { name: me.name }); this.xjAdvance(); break;
        case "9": this.xjPunishThenAdvance([me.id]); break;
        case "10": g.psychoId = me.id; this.log("psycho", { name: me.name }); this.xjAdvance(); break;
        case "J": this.xjPunishThenAdvance([left]); break;
        case "Q": this.xjPunishThenAdvance([right]); break;
        case "K":
          if (!g.kingSeen) { g.kingSeen = true; g.pending = { type: "kingRule", playerId: me.id }; g.stage = "pending"; }
          else this.xjPunishThenAdvance([me.id, me.id]); // 之后抽 K 受罚加倍（两条）
          break;
        default: this.xjAdvance();
      }
      return { ok: true };
    }
    if (!g.pending || g.pending.playerId !== me.id) return err("not-pending-player", 409);
    if (action.type === "designate" && g.pending.type === "designate") {
      if (!this.player(action.playerId) || !g.order.includes(action.playerId)) return err("bad-target");
      this.log("designate", { name: me.name, target: this.nameOf(action.playerId) });
      g.pending = null;
      this.xjPunishThenAdvance([action.playerId]);
      return { ok: true };
    }
    if (action.type === "pickLoser" && g.pending.type === "pickLoser") {
      if (!this.player(action.playerId) || !g.order.includes(action.playerId)) return err("bad-target");
      this.log("pickLoser", { name: me.name, target: this.nameOf(action.playerId) });
      g.pending = null;
      this.xjPunishThenAdvance([action.playerId]);
      return { ok: true };
    }
    if (action.type === "skipLoser" && g.pending.type === "pickLoser") {
      this.log("skipLoser", { name: me.name });
      g.pending = null;
      this.xjAdvance();
      return { ok: true };
    }
    if (action.type === "kingRule" && g.pending.type === "kingRule") {
      const text = String(action.text || "").trim().slice(0, 100);
      if (!text) return err("empty-rule");
      g.kingRule = text;
      this.log("kingRule", { text });
      g.pending = null;
      this.xjAdvance();
      return { ok: true };
    }
    return err("bad-action");
  }

  // ---------- 鳄鱼 ----------
  actCroc(me, action) {
    const room = this.room, g = room.g;
    if (action.type !== "press") return err("bad-action");
    if (g.stage !== "press") return err("bad-stage", 409);
    const t = this.requireTurn(me); if (t) return t;
    const tooth = Math.floor(Number(action.tooth));
    if (!(tooth >= 0 && tooth <= 12)) return err("bad-tooth");
    if (g.pressed.includes(tooth)) return err("already-pressed", 409);
    g.pressed.push(tooth);
    if (tooth === g.trap) {
      g.hit = tooth; g.stage = "done";
      this.log("pressHit", { name: me.name }); this.setResult("pressHit", { name: me.name });
      this.finishWithPunish([me.id]);
    } else {
      this.log("pressSafe", { name: me.name, tooth });
      room.turn = this.nextInOrder(g.order, me.id);
    }
    return { ok: true };
  }

  // ---------- 扫雷 ----------
  actMine(me, action) {
    const room = this.room, g = room.g;
    if (g.stage !== "dig") return err("bad-stage", 409);
    const r = Math.floor(Number(action.r)), c = Math.floor(Number(action.c));
    if (!(r >= 0 && r < g.rows && c >= 0 && c < g.cols)) return err("bad-cell");
    const cell = g.board[r][c];
    if (action.type === "flag") { // 不占轮次，参与者均可标
      if (cell.r) return err("already-revealed", 409);
      cell.f = !cell.f;
      return { ok: true };
    }
    if (action.type !== "reveal") return err("bad-action");
    const t = this.requireTurn(me); if (t) return t;
    if (cell.r) return err("already-revealed", 409);
    if (cell.f) return err("flagged", 409);
    if (!g.mines) { // 首翻必安全：点击格及周围不布雷
      const banned = new Set();
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) banned.add((r + dr) + "," + (c + dc));
      const spots = [];
      for (let i = 0; i < g.rows; i++) for (let j = 0; j < g.cols; j++) if (!banned.has(i + "," + j)) spots.push([i, j]);
      g.mines = shuffle(spots).slice(0, g.minesTotal);
      for (const [i, j] of g.mines) g.board[i][j].m = true;
      for (let i = 0; i < g.rows; i++) for (let j = 0; j < g.cols; j++) {
        let n = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const ni = i + dr, nj = j + dc;
          if (ni >= 0 && ni < g.rows && nj >= 0 && nj < g.cols && g.board[ni][nj].m) n++;
        }
        g.board[i][j].n = n;
      }
    }
    if (cell.m) {
      cell.r = true; g.hitCell = { r, c }; g.stage = "done";
      this.log("mineHit", { name: me.name }); this.setResult("mineHit", { name: me.name });
      this.finishWithPunish([me.id]);
      return { ok: true };
    }
    const stack = [[r, c]];
    while (stack.length) {
      const [i, j] = stack.pop();
      const cur = g.board[i][j];
      if (cur.r || cur.m) continue;
      cur.r = true; cur.f = false; g.revealedSafe++;
      if (cur.n === 0) {
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const ni = i + dr, nj = j + dc;
          if (ni >= 0 && ni < g.rows && nj >= 0 && nj < g.cols && !g.board[ni][nj].r) stack.push([ni, nj]);
        }
      }
    }
    if (g.revealedSafe >= g.rows * g.cols - g.minesTotal) {
      g.stage = "done"; room.phase = "over"; room.turn = null;
      this.log("mineWin"); this.log("over"); this.setResult("mineWin");
    } else room.turn = this.nextInOrder(g.order, me.id);
    return { ok: true };
  }

  // ---------- 猜炸弹 ----------
  actBomb(me, action) {
    const room = this.room, g = room.g;
    if (action.type !== "guess") return err("bad-action");
    if (g.stage !== "guess") return err("bad-stage", 409);
    const t = this.requireTurn(me); if (t) return t;
    const n = Math.floor(Number(action.n));
    if (!(n >= g.lo && n <= g.hi)) return err("out-of-range", 409);
    if (n === g.n) {
      g.guesses.push({ playerId: me.id, n, result: "hit" });
      g.stage = "done";
      this.log("bombHit", { name: me.name, n }); this.setResult("bombHit", { name: me.name, n });
      this.finishWithPunish([me.id]);
    } else {
      if (n < g.n) g.lo = n + 1; else g.hi = n - 1;
      g.guesses.push({ playerId: me.id, n, result: n < g.n ? "low" : "high" });
      this.log("guess", { name: me.name, n, lo: g.lo, hi: g.hi });
      room.turn = this.nextInOrder(g.order, me.id);
    }
    return { ok: true };
  }
}

// ---------- Worker 路由层 ----------
// helpers: { verifyAdult(env,token)->真值有效, cleanMode: bool | async (env)->bool }
// 非房间路径返回 null，交回主 Worker 继续处理。
async function handleRoomRequest(request, env, helpers = {}) {
  const url = new URL(request.url);
  const path = url.pathname;
  const routes = {
    "/party-api/room/create": "/create",
    "/party-api/room/join": "/join",
    "/party-api/room/action": "/action",
    "/party-api/room/state": "/state",
    "/party-api/room/ws": "/ws",
  };
  const internal = routes[path];
  if (!internal) return null;
  if (!env.PARTY_ROOM) return jsonResp({ ok: false, error: "room-not-configured" }, 500);

  const cleanMode = typeof helpers.cleanMode === "function"
    ? !!(await helpers.cleanMode(env))
    : typeof helpers.cleanMode === "boolean" ? helpers.cleanMode
    : !!(env.PARTY_KV && (await env.PARTY_KV.get("clean-mode")) === "1");
  const verifyAdult = async (token) => {
    if (!token || typeof helpers.verifyAdult !== "function") return false;
    try { return !!(await helpers.verifyAdult(env, token)); } catch { return false; }
  };
  const stubFor = (code) => env.PARTY_ROOM.get(env.PARTY_ROOM.idFromName(code));
  const callDO = (code, internalPath, payload) => stubFor(code).fetch(new Request("https://room" + internalPath, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
  }));

  if (internal === "/state" || internal === "/ws") {
    const code = String(url.searchParams.get("code") || "").trim().toUpperCase();
    const token = url.searchParams.get("token") || "";
    if (!code || !token) return jsonResp({ ok: false, error: "bad-request" }, 400);
    const headers = {};
    if (internal === "/ws") headers.upgrade = request.headers.get("upgrade") || "";
    return stubFor(code).fetch(new Request(
      "https://room" + internal + "?token=" + encodeURIComponent(token),
      { method: "GET", headers },
    ));
  }

  if (request.method !== "POST") return jsonResp({ ok: false, error: "method-not-allowed" }, 405);
  let body = {};
  try { body = await request.json(); } catch { return jsonResp({ ok: false, error: "bad-json" }, 400); }

  if (internal === "/create") {
    const name = clampName(body.name);
    if (!name) return jsonResp({ ok: false, error: "bad-name" }, 400);
    const lang = LANGS.includes(body.lang) ? body.lang : "zh";
    const game = GAMES[body.game] ? body.game : "tod";
    const mode = MODES.includes(body.mode) ? body.mode : "normal";
    const tier = TIERS.includes(body.tier) ? body.tier : "soft";
    if (cleanMode && mode !== "normal") return jsonResp({ ok: false, error: "clean" }, 403);
    if ((mode === "drink" || mode === "adult") && body.confirm !== true)
      return jsonResp({ ok: false, error: "need-confirm", mode }, 403);
    if (mode === "adult" && !(await verifyAdult(body.adultToken)))
      return jsonResp({ ok: false, error: "adult-not-verified" }, 403);
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = randStr(6, CODE_ABC);
      const resp = await callDO(code, "/create", { code, name, lang, game, mode, tier, _auth: { cleanMode } });
      if (resp.status !== 409) return resp;
    }
    return jsonResp({ ok: false, error: "code-conflict" }, 503);
  }

  if (internal === "/join") {
    const code = String(body.code || "").trim().toUpperCase();
    const name = clampName(body.name);
    if (!code || !name) return jsonResp({ ok: false, error: "bad-request" }, 400);
    return callDO(code, "/join", { name, confirm: body.confirm === true, _auth: { cleanMode } });
  }

  // /action
  const code = String(body.code || "").trim().toUpperCase();
  if (!code || !body.token || !body.action) return jsonResp({ ok: false, error: "bad-request" }, 400);
  const action = body.action;
  let adultVerified = false;
  if (action.type === "setMode" && action.mode === "adult") adultVerified = await verifyAdult(action.adultToken);
  return callDO(code, "/action", { token: body.token, action, _auth: { cleanMode, adultVerified } });
}

// ===== 主 Worker =====
// 灵狐派对 Worker：页面/PWA 文件走 jsDelivr，/party-api/* 走 KV 激活
// 绑定：KV namespace 绑定名 PARTY_KV；密钥 PARTY_ADMIN_TOKEN、PARTY_TOKEN_SECRET
// 成人题库存 KV 键 adult-content（JSON），不进公开仓、不进网页源码。
const UPSTREAM = "https://raw.githubusercontent.com/joker9885y-del/jinzhao-cloud/main/";
const UPSTREAM_FALLBACK = "https://cdn.jsdelivr.net/gh/joker9885y-del/jinzhao-cloud@main/";
const FILES = {
  "/": ["ju-hui-you-xi.html", "text/html; charset=utf-8"],
  "/index.html": ["ju-hui-you-xi.html", "text/html; charset=utf-8"],
  "/manifest.webmanifest": ["party-manifest.webmanifest", "application/manifest+json; charset=utf-8"],
  "/sw.js": ["party-sw.js", "text/javascript; charset=utf-8"],
};
const enc = new TextEncoder();
async function sha(s) {
  const h = await crypto.subtle.digest("SHA-256", enc.encode(String(s)));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function b64url(buf) {
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function sign(env, payload) {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey("raw", enc.encode(env.PARTY_TOKEN_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  return body + "." + b64url(sig);
}
async function verify(env, token) {
  if (!token || !env.PARTY_TOKEN_SECRET) return null;
  const [body, sig] = String(token).split(".");
  if (!body || !sig) return null;
  const key = await crypto.subtle.importKey("raw", enc.encode(env.PARTY_TOKEN_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const sigBytes = Uint8Array.from(atob(sig.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const ok = await crypto.subtle.verify("HMAC", key, sigBytes, enc.encode(body));
  if (!ok) return null;
  try { return JSON.parse(atob(body.replace(/-/g, "+").replace(/_/g, "/"))); } catch { return null; }
}
function json(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extraHeaders } });
}
// 反馈接口允许跨域：原型/镜像/其他域名打开页面也能提交到正式服务端
const FB_CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
};
function genCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const seg = () => Array.from({ length: 4 }, () => abc[Math.floor(Math.random() * abc.length)]).join("");
  return `JH-${seg()}-${seg()}-${seg()}`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.startsWith("/party-api/")) {
      const roomResp = await handleRoomRequest(request, env, {
        verifyAdult: async (e, token) => verify(e, token),
        cleanMode: async (e) => (await e.PARTY_KV.get("clean-mode")) === "1",
      });
      if (roomResp) return roomResp;
      const kv = env.PARTY_KV;
      const cleanMode = (await kv.get("clean-mode")) === "1";
      if (path === "/party-api/config") return json({ cleanMode });
      if (path === "/party-api/version" && request.method === "GET") {
        const v = await kv.get("app-version");
        return json(v ? JSON.parse(v) : { ver: "2026.12.29-actfix1", notes: "联机房间上线 · 激活不用重输码 · 底栏贴底" });
      }
      if (path === "/party-api/healthz") return json({ ok: true, cleanMode });

      let body = {};
      if (request.method === "POST") { try { body = await request.json(); } catch {} }

      if (path === "/party-api/activate" && request.method === "POST") {
        if (body.ageConfirmed !== true) return json({ ok: false, error: "请先确认已满18岁" }, 400);
        const code = String(body.code || "").trim().toUpperCase();
        const deviceId = String(body.deviceId || "").trim();
        if (!code || deviceId.length < 8) return json({ ok: false, error: "激活码无效" }, 400);
        // 失败限流：同 IP 10 分钟 20 次（KV 计数，近似）
        const ip = request.headers.get("cf-connecting-ip") || "unknown";
        const failKey = "fail:" + ip;
        const fails = Number((await kv.get(failKey)) || 0);
        if (fails >= 20) return json({ ok: false, error: "尝试次数过多，请稍后再试" }, 429);
        const codeHash = await sha(code);
        const raw = await kv.get("code:" + codeHash);
        const rec = raw ? JSON.parse(raw) : null;
        const fail = async (msg, status = 403) => {
          await kv.put(failKey, String(fails + 1), { expirationTtl: 600 });
          return json({ ok: false, error: msg }, status);
        };
        if (!rec || rec.revoked) return fail("激活码无效");
        if ((rec.bannedDevices || []).includes(await sha(deviceId))) return fail("该设备已被解绑，请联系售后");
        const devHash = await sha(deviceId);
        if (!Array.isArray(rec.deviceHashes)) rec.deviceHashes = rec.deviceHash ? [rec.deviceHash] : [];
        if (!rec.deviceHashes.includes(devHash)) {
          if (rec.deviceHashes.length < 3) {
            rec.deviceHashes.push(devHash);
          } else {
            // 三台已满：自动换绑每月限次，顶掉最早一台
            const limit = rec.days === 0 ? 3 : rec.days >= 365 ? 2 : rec.days >= 30 ? 1 : 0;
            const month = new Date().toISOString().slice(0, 7);
            if (!rec.rebind || rec.rebind.month !== month) rec.rebind = { month, count: 0 };
            if (rec.rebind.count >= limit) return fail("该激活码已绑定3台设备，本月换绑次数已用完");
            rec.rebind.count++; rec.deviceHashes.shift(); rec.deviceHashes.push(devHash);
          }
          rec.deviceHash = devHash;
          await kv.put("code:" + codeHash, JSON.stringify(rec));
        }
        if (!rec.activatedAt) {
          rec.activatedAt = Date.now();
          rec.expiresAt = rec.days > 0 ? Date.now() + rec.days * 86400000 : 0;
          await kv.put("code:" + codeHash, JSON.stringify(rec));
        }
        if (rec.expiresAt && rec.expiresAt <= Date.now()) return json({ ok: false, error: "激活已到期", expiresAt: rec.expiresAt }, 403);
        const email = String(body.email || "").trim().toLowerCase().slice(0, 120);
        if (email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && rec.email !== email) {
          rec.email = email;
          await kv.put("code:" + codeHash, JSON.stringify(rec));
        }
        const token = await sign(env, { c: codeHash, d: devHash, exp: rec.expiresAt || 0 });
        return json({ ok: true, token, expiresAt: rec.expiresAt || 0, cleanMode });
      }

      if (path === "/party-api/adult" && request.method === "POST") {
        if (cleanMode) return json({ ok: false, error: "clean", cleanMode: true }, 403);
        const p = await verify(env, body.token);
        if (!p) return json({ ok: false, error: "未激活" }, 403);
        const raw = await kv.get("code:" + p.c);
        const rec = raw ? JSON.parse(raw) : null;
        if (!rec || rec.revoked || (rec.bannedDevices || []).includes(p.d)) return json({ ok: false, error: "激活无效" }, 403);
        if (!Array.isArray(rec.deviceHashes)) rec.deviceHashes = rec.deviceHash ? [rec.deviceHash] : [];
        if (!rec.deviceHashes.includes(p.d)) {
          // 静默重绑：token 本身有效但本端被顶掉（微信/Safari/桌面图标隔离存储占满3槽后互相顶绑），
          // 自动 LRU 顶最早一台恢复本端，用户不用重输码；每天限10次防共享滥用。
          const day = new Date().toISOString().slice(0, 10);
          if (!rec.autoRebind || rec.autoRebind.day !== day) rec.autoRebind = { day, count: 0 };
          if (rec.autoRebind.count >= 10) return json({ ok: false, error: "激活无效" }, 403);
          rec.autoRebind.count++;
          if (rec.deviceHashes.length >= 3) rec.deviceHashes.shift();
          rec.deviceHashes.push(p.d); rec.deviceHash = p.d;
          await kv.put("code:" + p.c, JSON.stringify(rec));
        }
        if (rec.expiresAt && rec.expiresAt <= Date.now()) return json({ ok: false, error: "激活已到期", expiresAt: rec.expiresAt }, 403);
        const lang = ["en", "th"].includes(body.lang) ? body.lang : "zh";
        const zhRaw = await kv.get("adult-content");
        let contentRaw = lang === "zh" ? null : await kv.get("adult-content-" + lang);
        if (!contentRaw) contentRaw = zhRaw;
        if (!contentRaw) return json({ ok: false, error: "内容未就绪" }, 500);
        const resp = { ok: true, expiresAt: rec.expiresAt || 0, lang, content: JSON.parse(contentRaw) };
        if (lang !== "zh" && zhRaw && contentRaw !== zhRaw) resp.contentZh = JSON.parse(zhRaw);
        return json(resp);
      }


      if (path === "/party-api/feedback" && request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: FB_CORS });
      }
      if (path === "/party-api/feedback" && request.method === "POST") {
        const text = String(body.text || "").trim().slice(0, 1000);
        if (!text) return json({ ok: false, error: "反馈内容不能为空" }, 400, FB_CORS);
        // 幂等：同一草稿重试/补发带同一 cid，已落库直接回成功不重复存
        const cid = String(body.cid || "").trim().slice(0, 64);
        if (cid && (await kv.get("feedbackcid:" + cid))) return json({ ok: true, duplicate: true }, 200, FB_CORS);
        const ip = request.headers.get("cf-connecting-ip") || "unknown";
        const rlKey = "fb:" + ip;
        const n = Number((await kv.get(rlKey)) || 0);
        if (n >= 10) return json({ ok: false, error: "提交太频繁，请稍后再试" }, 429, FB_CORS);
        await kv.put(rlKey, String(n + 1), { expirationTtl: 3600 });
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        await kv.put("feedback:" + id, JSON.stringify({
          text, contact: String(body.contact || "").trim().slice(0, 100),
          at: Date.now(), ua: String(request.headers.get("user-agent") || "").slice(0, 120),
        }));
        if (cid) await kv.put("feedbackcid:" + cid, id, { expirationTtl: 604800 });
        return json({ ok: true, id }, 200, FB_CORS);
      }

      if (path.startsWith("/party-api/admin/")) {
        if (!env.PARTY_ADMIN_TOKEN || request.headers.get("x-admin-token") !== env.PARTY_ADMIN_TOKEN)
          return json({ ok: false, error: "unauthorized" }, 401);
        if (path === "/party-api/admin/codes" && request.method === "POST") {
          const days = Number.isFinite(body.days) ? Math.max(0, Math.floor(body.days)) : 30;
          const count = Math.min(100, Math.max(1, Math.floor(body.count || 1)));
          const codes = [];
          for (let i = 0; i < count; i++) {
            const code = genCode();
            await kv.put("code:" + (await sha(code)), JSON.stringify({
              days, note: String(body.note || "").slice(0, 100), createdAt: Date.now(),
              deviceHash: null, activatedAt: 0, expiresAt: 0, revoked: false,
            }));
            codes.push(code);
          }
          return json({ ok: true, codes, days });
        }
        if (path === "/party-api/admin/content" && request.method === "POST") {
          const lang = ["en", "th", "zh"].includes(body.lang) ? body.lang : null;
          const c = body.content || {};
          const want = { punishSoft: 100, punishHot: 72, punishXhot: 60, truthAdult: 32, dareAdult: 32 };
          if (!lang) return json({ ok: false, error: "bad lang" }, 400);
          for (const k of Object.keys(want)) {
            if (!Array.isArray(c[k]) || c[k].length !== want[k] || c[k].some((x) => typeof x !== "string" || !x.trim()))
              return json({ ok: false, error: "bad content " + k }, 400);
          }
          const payload = JSON.stringify(c);
          if (payload.length > 300000) return json({ ok: false, error: "too large" }, 400);
          await kv.put(lang === "zh" ? "adult-content" : "adult-content-" + lang, payload);
          return json({ ok: true, lang, bytes: payload.length });
        }
        if (path === "/party-api/admin/clean" && request.method === "POST") {
          await kv.put("clean-mode", body.cleanMode === true ? "1" : "0");
          return json({ ok: true, cleanMode: body.cleanMode === true });
        }
        if ((path === "/party-api/admin/unbind" || path === "/party-api/admin/revoke") && request.method === "POST") {
          const codeHash = await sha(String(body.code || "").trim().toUpperCase());
          const raw = await kv.get("code:" + codeHash);
          if (!raw) return json({ ok: false, error: "码不存在" }, 404);
          const rec = JSON.parse(raw);
          if (path.endsWith("unbind")) { rec.bannedDevices = [...new Set([...(rec.bannedDevices || []), ...(rec.deviceHashes || []), rec.deviceHash].filter(Boolean))]; rec.deviceHash = null; rec.deviceHashes = []; } else rec.revoked = true;
          await kv.put("code:" + codeHash, JSON.stringify(rec));
          return json({ ok: true, expiresAt: rec.expiresAt || 0 });
        }
        if (path === "/party-api/admin/icon" && request.method === "POST") {
          const size = String(body.size || "");
          if ((size !== "192" && size !== "512") || !body.b64) return json({ ok: false, error: "bad icon" }, 400);
          await kv.put("icon-" + size, String(body.b64));
          return json({ ok: true, size });
        }

        if (path === "/party-api/admin/version" && request.method === "POST") {
          const ver = String(body.ver || "").slice(0, 40), notes = String(body.notes || "").slice(0, 200);
          if (!ver) return json({ ok: false, error: "ver required" }, 400);
          await kv.put("app-version", JSON.stringify({ ver, notes }));
          return json({ ok: true, ver });
        }
        if (path === "/party-api/admin/feedback" && request.method === "GET") {
          const list = await kv.list({ prefix: "feedback:" });
          const items = [];
          for (const k of list.keys.slice(-100)) {
            const raw = await kv.get(k.name);
            if (raw) items.push({ id: k.name.slice(9), ...JSON.parse(raw) });
          }
          items.sort((a, b) => b.at - a.at);
          return json({ ok: true, total: list.keys.length, items });
        }
        if (path === "/party-api/admin/find" && request.method === "POST") {
          const email = String(body.email || "").trim().toLowerCase();
          const list = await kv.list({ prefix: "code:" });
          const hits = [];
          for (const k of list.keys) {
            const raw = await kv.get(k.name);
            if (!raw) continue;
            const rec = JSON.parse(raw);
            if (rec.email === email) hits.push({ days: rec.days, note: rec.note, activatedAt: rec.activatedAt, expiresAt: rec.expiresAt, devices: (rec.deviceHashes || []).length, revoked: !!rec.revoked });
          }
          return json({ ok: true, email, hits });
        }
        if (path === "/party-api/admin/stats" && request.method === "GET") {
          const list = await kv.list({ prefix: "code:" });
          return json({ ok: true, cleanMode, total: list.keys.length });
        }
      }
      return json({ ok: false, error: "not found" }, 404);
    }

    if (path === "/icon-192.png" || path === "/icon-512.png") {
      const b64 = await env.PARTY_KV.get("icon-" + path.slice(6, 9));
      if (!b64) return new Response("not found", { status: 404 });
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      return new Response(bin, { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
    }
    const file = FILES[path];
    if (!file) return new Response("not found", { status: 404 });
    let res = await fetch(UPSTREAM + file[0], { cf: { cacheTtl: 60 } });
    if (!res.ok) res = await fetch(UPSTREAM_FALLBACK + file[0], { cf: { cacheTtl: 300 } });
    if (!res.ok) return new Response("upstream error", { status: 502 });
    return new Response(res.body, {
      headers: { "content-type": file[1], "cache-control": (path === "/sw.js" || path === "/" || path === "/index.html") ? "no-cache" : "public, max-age=300" },
    });
  },
};

export { PartyRoom };
